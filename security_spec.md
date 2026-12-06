# Security Specification (`projects/{projectId}`)

## 1. Data Invariants
1. A `PcbProject` document in `/projects/{projectId}` can ONLY be read, listed, created, updated, or deleted by the authenticated, email-verified owner whose `request.auth.uid == ownerId`.
2. `projectId` and `data.id` must strictly match `^[a-zA-Z0-9_-]+$` and stay <= 128 characters.
3. `ownerId` and `createdAt` are immutable once created (`incoming().ownerId == existing().ownerId`, `incoming().createdAt == existing().createdAt`).
4. `createdAt` and `updatedAt` must equal `request.time` (server timestamps).
5. Unbounded resource exhaustion is blocked via strict `.size()` limits on `name` (<= 120), `sketchCode` (<= 40000), `placed` (<= 120), `editedTraces` (<= 300), `deletedTraceIds` (<= 300), `customTraces` (<= 300), `customVias` (<= 200), and `config` dimensions (`40..240`).
6. Shadow/ghost fields are rejected via `keys().hasAll(...) && keys().hasOnly(...)` on `create` and `affectedKeys().hasOnly(...)` on `update`.

## 2. Dirty Dozen Adversarial Payloads
1. Unauthenticated read/list/create -> PERMISSION_DENIED
2. Cross-user `get` on another owner's `projectId` -> PERMISSION_DENIED
3. Unscoped `list` query by another user -> PERMISSION_DENIED (rule evaluates `resource.data.ownerId == request.auth.uid`)
4. Identity spoofing (`ownerId` set to another UID on `create`) -> PERMISSION_DENIED
5. Ownership hijack (`ownerId` changed on `update`) -> PERMISSION_DENIED
6. Unverified email token (`email_verified == false`) -> PERMISSION_DENIED
7. Document ID poisoning (`../evil` or 500-char ID) -> PERMISSION_DENIED (`isValidId`)
8. Shadow field injection (`isAdmin: true` or `extra: 1`) on `create` -> PERMISSION_DENIED (`hasOnly`)
9. Shadow field injection on `update` -> PERMISSION_DENIED (`affectedKeys().hasOnly(...)`)
10. Timestamp spoofing (`createdAt` or `updatedAt` forged to client timestamp != `request.time`) -> PERMISSION_DENIED
11. Resource poisoning (`sketchCode` > 40KB or `placed` > 120 items or invalid element types) -> PERMISSION_DENIED
12. `createdAt` mutation during `update` -> PERMISSION_DENIED (`incoming().createdAt == existing().createdAt`)
