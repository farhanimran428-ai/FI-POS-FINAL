import express from 'express';
import fs from 'fs';
import JSZip from 'jszip';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import { extractInventoryFromBuffer } from './server/importEngine.ts';
import { buildStagingRowsFromMappedColumns } from './src/utils/importHelpers.ts';

const PORT = 3000;

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '28mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      service: 'fi-pos-android',
      database: 'firebase-firestore',
      version: '3.0.0',
    });
  });

  // Stateless file parser for Excel / CSV / ODS / PDF / OCR pre-import staging
  // Does not store or mutate database state; staging and final commits go to Firebase Firestore.
  app.post('/api/import/extract', async (req, res) => {
    const { fileName, mimeType, fileBase64, forceOcr, stockManagementEnabled } = req.body ?? {};
    const safeName =
      typeof fileName === 'string' && fileName.trim() ? path.basename(fileName.trim()) : 'upload.csv';
    const ext = safeName.toLowerCase().split('.').pop() || '';
    const allowedExts = ['pdf', 'xlsx', 'xlsm', 'ods', 'csv', 'tsv', 'txt', 'png', 'jpg', 'jpeg', 'webp'];
    if (!allowedExts.includes(ext)) {
      return res.status(400).json({
        error: `Unsupported file type ".${ext}". Supported formats: PDF, Excel (.xlsx/.xlsm), OpenDocument (.ods), CSV/TSV/TXT, and scanned PNG/JPG/WEBP images.`,
      });
    }
    if (typeof fileBase64 !== 'string' || !fileBase64.trim()) {
      return res.status(400).json({ error: 'Uploaded file payload is empty.' });
    }

    const buffer = Buffer.from(fileBase64, 'base64');
    if (buffer.length === 0 || buffer.length > 20 * 1024 * 1024) {
      return res.status(400).json({ error: 'File must be between 1 byte and 20 MB.' });
    }

    try {
      const extracted = await extractInventoryFromBuffer({
        fileName: safeName,
        mimeType: typeof mimeType === 'string' ? mimeType : '',
        buffer,
        forceOcr: Boolean(forceOcr),
      });

      const rows = buildStagingRowsFromMappedColumns(
        extracted.rawRows,
        extracted.suggestedMappings,
        Boolean(stockManagementEnabled ?? true),
        true
      );

      return res.json({
        ...extracted,
        rows,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return res.status(422).json({ error: msg });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    // Dev-only clean source archive download (excludes secrets, node_modules, and build outputs).
    app.get('/api/export-project.zip', async (_req, res) => {
      const rootDir = process.cwd();
      const ignoredDirs = new Set([
        'node_modules',
        'dist',
        'dev-dist',
        '.git',
        'coverage',
        'build',
      ]);
      const zip = new JSZip();

      const shouldSkipFile = (name: string): boolean => {
        if (name === '.DS_Store') return true;
        if (name.endsWith('.zip') || name.endsWith('.log')) return true;
        if (name.startsWith('.env') && name !== '.env.example') return true;
        return false;
      };

      const walk = (absDir: string, relDir: string) => {
        const entries = fs.readdirSync(absDir, { withFileTypes: true });
        for (const entry of entries) {
          if (entry.isSymbolicLink()) continue;
          const absPath = path.join(absDir, entry.name);
          const relPath = relDir ? `${relDir}/${entry.name}` : entry.name;
          if (entry.isDirectory()) {
            if (ignoredDirs.has(entry.name)) continue;
            walk(absPath, relPath);
          } else if (entry.isFile()) {
            if (shouldSkipFile(entry.name)) continue;
            zip.file(relPath, fs.readFileSync(absPath));
          }
        }
      };

      try {
        walk(rootDir, '');
        const archive = await zip.generateAsync({
          type: 'nodebuffer',
          compression: 'DEFLATE',
          compressionOptions: { level: 6 },
        });
        res.setHeader('Content-Type', 'application/zip');
        res.setHeader('Content-Disposition', 'attachment; filename="FI_POS_for_Devin.zip"');
        res.setHeader('Cache-Control', 'no-store');
        res.setHeader('Content-Length', String(archive.length));
        return res.send(archive);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return res.status(500).json({ error: `Failed to generate export archive: ${msg}` });
      }
    });

    process.env.DISABLE_HMR = 'true';
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
        watch: null,
      },
      appType: 'spa',
    });

    // HMR is disabled behind the Cloud Run proxy; serve Vite client helpers without opening a WebSocket.
    app.get('/@vite/client', (_req, res) => {
      res.type('application/javascript').send(`
const sheetsMap = new Map();
export class ErrorOverlay {}
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style && style.parentNode) {
    style.parentNode.removeChild(style);
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  const noop = () => {};
  return { data: {}, accept: noop, prune: noop, dispose: noop, decline: noop, invalidate: noop, on: noop, off: noop, send: noop };
}
export function injectQuery(url, queryToInject) {
  if (!url || (url[0] !== '.' && url[0] !== '/')) return url;
  const pathname = url.replace(/[?#].*$/, '');
  const u = new URL(url, 'http://vite.dev');
  return pathname + '?' + queryToInject + (u.search ? '&' + u.search.slice(1) : '') + (u.hash || '');
}
`);
    });

    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`FI POS Android server running on http://localhost:${PORT}`);
  });
}

startServer();
