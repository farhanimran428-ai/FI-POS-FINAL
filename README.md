# Farhan Imran POS (FI POS)

Offline-first Android-oriented retail Point of Sale (PWA) built with React 19, Vite, Tailwind CSS v4, Express, and Firebase Firestore (with Google Sign-In and persistent offline cache). Supports bilingual English/Urdu UI and receipts, PKR currency (`Asia/Karachi`), multi-branch inventory, Customer Khata Book, WhatsApp invoice sharing, bulk inventory import (CSV/Excel/ODS/PDF/image OCR), and Bluetooth/OTG thermal printing.

## Quick Start

```bash
npm install
cp .env.example .env
npm run dev
```

The server listens on `http://localhost:3000`.

### Scripts

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start Express + Vite middleware dev server (`tsx server.ts`) on port `3000` |
| `npm run lint` | TypeScript check (`tsc --noEmit`) |
| `npm run build` | Production Vite + PWA bundle into `dist/` |
| `npm run start` | Serve built app + API (`node server.ts` — requires Node with native TypeScript stripping, or run via `npx tsx server.ts`) |
| `npm run preview` | Preview built frontend only (no `/api/*` routes) |
| `npx eslint firestore.rules` | Validate Firestore security rules using `@firebase/eslint-plugin-security-rules` |

## Environment Variables

See `.env.example` (never commit real secrets):

- `GEMINI_API_KEY` — Server-side only; used by `server/importEngine.ts` when extracting/OCR'ing uploaded inventory images/PDFs via `@google/genai`.
- `APP_URL` — Public base URL of the hosted app.
- `FI_ADMIN_PASSCODE` — Optional server-side admin passcode placeholder.

Firebase client configuration lives in `firebase-applet-config.json` (loaded by `src/firebase.ts`). It contains standard public Firebase web client settings and `firestoreDatabaseId`.

## Architecture & Key Files

- `server.ts` — Express entry point serving `/api/health`, stateless `/api/import/extract` (max 20 MB upload parsed in memory), and Vite middleware in dev (or `dist/` in production).
- `server/importEngine.ts` — Stateless parser for PDF (`unpdf`), Excel/CSV/ODS (`exceljs` / `jszip`), and optional Gemini OCR extraction.
- `src/App.tsx` — Main SPA shell, auth gating, fixed sidebar/header layout with independent sidebar & content scroll panes, and state wiring.
- `src/firebase.ts` — Firebase initialization with `persistentLocalCache` + `persistentMultipleTabManager`, Google Sign-In, and structured `handleFirestoreError`.
- `src/services/firestoreDb.ts` — All Firestore reads/writes and workspace bootstrap (`initializeBusinessWorkspace` commits `businesses/{businessId}` with `seeded: false` before seeding subcollections in an atomic `writeBatch` so `isBusinessOwner()` rules succeed).
- `src/components/` — Feature modules:
  - `SetupWizard.tsx`, `PosTerminal.tsx`, `CatalogInventoryViews.tsx`, `KhataBookView.tsx`
  - `InventoryImportWorkspace.tsx`, `WhatsAppDashboardView.tsx`, `FinanceSyncAdminViews.tsx`
  - `PersonalizationCenterView.tsx`, `ReceiptPreviewModal.tsx`, `PWAInstallButton.tsx`, `ErrorBoundary.tsx`
- `src/utils/` — Domain engines (`khataEngine.ts`, `importCommitEngine.ts`, `importHelpers.ts`, `personalizationThemes.ts`, `posHelpers.ts`, `receiptPrinter.ts`).
- `firestore.rules` — Firestore security rules (enforces verified user, `ownerUid`, `isBusinessOwner`, and strict schema checks).
- `firebase-blueprint.json` & `security_spec.md` — Data model and security specification synced with `firestore.rules`.
- `vite.config.ts` — Vite + Tailwind v4 + `vite-plugin-pwa` config, plus a `copy-unbundled-src-assets` build hook that copies `src/assets/` into `dist/src/assets/`.

## Notes for Devin / Follow-Up Work

1. **Firebase Authorized Domains**: Add any new dev/staging/production hostname in Firebase Console → Authentication → Settings → Authorized domains so Google Sign-In popups work outside AI Studio.
2. **Firestore Security Rules**: Review `firestore.rules` carefully before broader production rollout, and re-run `npx eslint firestore.rules` after any edits. Remember the database uses a named Firestore database ID (`firebaseConfig.firestoreDatabaseId`).
3. **Dev HMR Proxy Stub**: `server.ts` disables Vite HMR (`DISABLE_HMR='true'`) and serves a minimal no-op `/@vite/client` stub to prevent WebSocket errors behind Cloud Run proxies. You can re-enable normal Vite HMR for local-only development if desired.
4. **Production Start Script**: `package.json` uses `"start": "node server.ts"`. If your hosting Node version doesn't strip TypeScript natively, either compile `server.ts` or run `NODE_ENV=production npx tsx server.ts`.
5. **Automated Android APK & Windows Setup Builds**: `.github/workflows/build-fi-pos.yml` packages this existing React/Vite/Firebase project (no Flutter/Supabase exists in this repo) on push to `main`/`master` or via manual **Actions → Run workflow**:
   - **Android (`FI_POS_Android.apk`)**: Built on `ubuntu-latest` with Capacitor 7, Java 21, and Android SDK (`capacitor.config.json` + `scripts/configure-android.mjs`). Signs with optional `ANDROID_KEYSTORE_BASE64` secrets, or generates a valid installable PKCS12 release keystore automatically if secrets are unset.
   - **Windows (`FI_POS_Windows_Setup.exe`)**: Built on `windows-latest` with Electron + `electron-builder` (`desktop/`) and compiled into an Inno Setup 6 installation wizard (`desktop/installer/FI_POS_Setup.iss`) with Desktop/Start Menu shortcuts and uninstall support.
6. **Clean Exports**: Do not commit `node_modules/`, `dist/`, `dev-dist/`, `android/`, `desktop/dist-desktop/`, `*.apk`, `*.exe`, or `.env*` files.
