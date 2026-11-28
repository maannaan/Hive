# Milestone 3.1 — Shared context hardening

## Sticky per-item removal

- Column `project_context_shares.user_removed_at` (nullable timestamp).
- Explicit `DELETE …/shared-context/:shareId` sets `status=removed` **and** `user_removed_at=now()`.
- Routine sync and re-enabling `shareToProject` **never** clear `user_removed_at` or auto-activate those rows.
- Lifecycle removals (source delete/clear, permission off) set `status=removed` without setting `user_removed_at`; sync may restore those.
- Source soft-delete + recreate keeps the same `source_context_item_id`, so sticky opt-out survives.

## Explicit reshare

`POST /api/v1/projects/:projectId/shared-context/reshare`  
Body: `{ sourceContextItemId }`

- Requires project write role.
- Verifies item belongs to the project, source is active, workspace is active, `shareToProject` is true.
- Clears `user_removed_at` and sets share `active`.
- Cross-project / guessed IDs → 403/404 without leakage.

## Pagination / counts

- List loads project shares, **filters to discoverable**, then applies `limit`/`offset`.
- `total` is the eligible count only.
- Ordering: `created_at ASC`, `id ASC` (deterministic).
- Status `discoverableCount` / `byWorkspace` only include eligible shares; removed/stale names are not leaked via empty workspace buckets.

## Migration

`packages/database/drizzle/0004_productive_landau.sql`
