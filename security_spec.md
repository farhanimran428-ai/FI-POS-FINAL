# FI POS Android — Security Specification (Phase 0)

## 1. Data Invariants
1. **Business Ownership Gate**: Every business workspace `/businesses/{businessId}` must store `ownerUid == request.auth.uid`, verified email (`request.auth.token.email_verified == true`), and valid IDs (`^[a-zA-Z0-9_\-]+$`, max 128 chars).
2. **Subcollection Master Gate**: Every subcollection document under `/businesses/{businessId}/...` must carry `ownerUid == request.auth.uid` and `businessId == businessId`, and `get(/databases/$(database)/documents/businesses/$(businessId)).data.ownerUid == request.auth.uid`.
3. **Immutable Financial Logs**: `khataLedger`, `returns`, `stockAdjustments`, `priceAuditLogs`, `auditLogs`, `purchases`, `backups` never permit `update` or `delete`. Corrections to Khata use reversal entries only.
4. **Terminal State & Action Updates**: `sales` can only update `status` (`completed` -> `partial_return` / `returned`) and `updatedAt`. `importBatches` can only update `status` (to `rolled_back` / `partial_rollback`), `rolledBackAt`, `rollbackNotes`, and `updatedAt` when not already `rolled_back`.
5. **PII Protection**: `customers`, `suppliers`, `staff`, and `businesses` never allow blanket reads or unowned list queries (`allow list` requires `existing().ownerUid == request.auth.uid`).
6. **Temporal Integrity**: All document creations enforce `incoming().createdAt == request.time`; all mutable updates enforce `incoming().createdAt == existing().createdAt` and `incoming().updatedAt == request.time`.

## 2. Adversarial "Dirty Dozen" Payloads (Expected: PERMISSION_DENIED)
1. **Cross-tenant read**: Non-owner `userB` reads `/businesses/biz_a/customers/cust_1`.
2. **Owner spoofing on create**: Authenticated `userB` writes product with `ownerUid: "userA"`.
3. **Ghost field shadow injection**: Adding `"isAdmin": true` or `"ghostField": 123` to a Product or Business write.
4. **Unverified email bypass**: Auth token with `email_verified: false` attempts write on `/businesses/biz_a`.
5. **ID poisoning**: Document ID `"bad/../../../id"` or >128 chars.
6. **Client timestamp forgery**: Setting `createdAt` to a past timestamp instead of `request.time`.
7. **Immutable ledger tampering**: Calling `update` or `delete` on `/businesses/biz_a/khataLedger/kh_1`.
8. **Returned sale reopening**: Attempting to update `totalAmount` or revert `status: 'returned'` back to `'completed'`.
9. **Double batch rollback**: Updating an `importBatches` doc whose `status == 'rolled_back'`.
10. **Blanket collection list**: Listing `customers` without matching `ownerUid == request.auth.uid`.
11. **Oversized string DoW attack**: Writing a 10KB `name` or 500KB `description` string into a Product.
12. **Missing required keys**: Writing a partial SaleRecord without `idempotencyKey` or with empty `items: []`.
