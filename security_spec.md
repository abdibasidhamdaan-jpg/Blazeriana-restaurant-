# Security Specification — MY RESTAURANT POS

## Data Invariants
1. Every tenant document (`/tenants/{tenantId}`) belongs to a single verified `ownerUid`.
2. Every subcollection record (`staff`, `tables`, `orders`, `shifts`, `records`, `auditLogs`) verifies parent ownership via `get()` on `/tenants/{tenantId}`.
3. Only the verified owner (`request.auth.token.email_verified == true`) or verified Admin (`hamdaangurey@gmail.com` or `/admins/{uid}`) may read, list, create, update, or delete tenant records.
4. `ownerUid` and `createdAt` are immutable after creation.
5. `auditLogs` are strictly append-only (no client `update` or `delete`).
6. Staff PINs are stored exclusively as salted SHA-256 hashes, never plaintext.

## Dirty Dozen Payloads (Verified Denied)
1. Unauthenticated read of `/tenants/t1/orders/o1` -> DENIED
2. Unverified email write to `/tenants/t1` -> DENIED
3. Cross-tenant read of `/tenants/other/staff/s1` -> DENIED
4. Shadow field injection `{ isSuperAdmin: true }` on `/tenants/t1` -> DENIED
5. Poisoned 500-char doc ID `/tenants/t1/tables/aaa...` -> DENIED
6. `ownerUid` spoofing on create -> DENIED
7. Mutating `ownerUid` on update -> DENIED
8. Negative/non-numeric order total -> DENIED
9. Oversized `restaurantName` (> 120 chars) -> DENIED
10. Deleting an immutable audit log entry -> DENIED
11. Updating a closed shift without admin override -> DENIED
12. Querying `/tenants` without `ownerUid == request.auth.uid` scope -> DENIED
