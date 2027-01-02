# VidForge Organic Growth Platform — Security Specification (Phase 0)

## Data Invariants
1. **Default Deny:** Any path not explicitly matched is denied for both read and write.
2. **Admin Identity:** Administrative access requires `request.auth != null && request.auth.token.email_verified == true` AND either membership in the server-configured `ADMIN_EMAILS` owner allowlist (and matching Firestore rules owner check) or an existing `adminUsers/{request.auth.uid}` document. Client claims or local storage flags are never trusted.
3. **Draft Privacy:** Public visitors may read `/articles/{articleId}` ONLY when `resource.data.status == 'published'`. Drafts, researching, in_review, approved, scheduled, unpublished, and archived articles are strictly restricted to verified admins.
4. **No Self-Promotion:** Users cannot create or mutate `/adminUsers/{uid}` unless already an authorized admin.
5. **Version History Integrity:** `/articles/{articleId}/versions/{versionId}` is admin-only and enforces parent existence (`exists(/databases/$(database)/documents/articles/$(articleId))`).
6. **PII-Free Public Telemetry:** `/conversionEvents/{eventId}` allows bounded public creation ONLY for strictly typed non-PII fields (`articleSlug`, `toolId`, `eventType`, `createdAt == request.time`), with no read/list/update/delete for non-admins.
7. **Immutable Audit Trail:** `/activityLogs/{logId}` is append-only (`allow update, delete: if false`) and admin-only, with `actorUid == request.auth.uid` and `createdAt == request.time`.
8. **ID & Size Hardening:** Every single-doc operation validates `isValidId(id)` (`^[a-zA-Z0-9_\-]+$`, max 128 chars) and every string/list checks bounded `.size()`.

## Dirty Dozen Adversarial Test Payloads
1. Unauthenticated read of draft article (`status: "draft"`) -> **DENIED**
2. Unauthenticated `list` on `/articles` without `where('status', '==', 'published')` -> **DENIED**
3. Authenticated non-admin attempting `create` on `/adminUsers/{uid}` (self-promotion) -> **DENIED**
4. Spoofed owner email with `email_verified: false` -> **DENIED**
5. Non-admin `create` / `update` on `/articles/{id}` -> **DENIED**
6. Admin `create` on `/articles/{id}` with ghost field `{ isSuperAdmin: true }` -> **DENIED** (strict `hasOnly`)
7. Document ID poisoning (`/articles/../../../etc/passwd` or 1.5KB string) -> **DENIED** (`isValidId`)
8. Unauthenticated `create` on `/conversionEvents/{id}` containing extra field `{ email: "a@b.com" }` or invalid `eventType` -> **DENIED**
9. Admin attempting `update` or `delete` on `/activityLogs/{id}` -> **DENIED** (append-only)
10. Admin attempting `create` on `/articles/{id}` with spoofed `ownerUid` != `request.auth.uid` -> **DENIED**
11. Unauthenticated `get` / `list` on `/topicRegistry`, `/contentOpportunities`, `/integrationSettings`, `/activityLogs` -> **DENIED**
12. `create` on `/articles/{missingId}/versions/{v1}` where parent article does not exist -> **DENIED** (Master Gate)
