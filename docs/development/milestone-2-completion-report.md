# Milestone 2 completion report

## 1. Architecture and schema changes

Built on Milestone 1 (`84d912ed0df4d38aad1a7ae5829d784553e44f86`) without changing the product blueprint.

**Migration** `packages/database/drizzle/0002_majestic_kid_colt.sql`:

- Enums: `context_item_type`, `context_item_status` (`active|deleted|revoked`), `sync_run_status`
- `workspace_context_items` — provenance, hashes, capped `content_text`, `item_key`, soft statuses
- `workspace_sync_runs` — preview/approval/sync lifecycle, `manifest_hash`, hashed approval token, `scan_complete_at`, preview item snapshot
- `workspaces` extended — `local_root_name`, `last_sync_at`, `connector_version`

**New app** `apps/hive-connector` (`@hive/hive-connector`): read-only local scanner + enroll/preview/sync/disconnect CLI.

## 2. API routes and contracts

Contracts: `packages/contracts/src/context.ts`  
Domain helpers: `packages/domain/src/context.ts`  
Service: `apps/hive-api/src/services/context.ts`

| Method | Path                                                 | Auth                 |
| ------ | ---------------------------------------------------- | -------------------- |
| POST   | `/api/v1/workspaces/:workspaceId/context/preview`    | workspace credential |
| POST   | `/api/v1/workspaces/:workspaceId/context/approvals`  | workspace credential |
| POST   | `/api/v1/workspaces/:workspaceId/context/sync`       | workspace credential |
| POST   | `/api/v1/workspaces/:workspaceId/context/disconnect` | workspace credential |
| GET    | `/api/v1/projects/:projectId/context`                | user bearer          |
| GET    | `/api/v1/workspaces/:workspaceId/context`            | user bearer          |
| GET    | `/api/v1/context/:itemId`                            | user bearer          |
| GET    | `/api/v1/workspaces/:workspaceId/sync-status`        | user bearer          |
| DELETE | `/api/v1/context/:itemId`                            | user bearer (write)  |
| DELETE | `/api/v1/workspaces/:workspaceId/context`            | user bearer (write)  |

Permission mapping enforced server-side: `allowInboundSync` for any sync; `shareContext` for metadata/inventory/git; `shareFiles` for document/config bodies.

## 3. Security adjustments implemented

1. **Deletion manifest** — sync only deletes keys in explicit `deletionManifest` after `scanComplete: true`; unknown keys rejected; missing-from-scan does not auto-delete.
2. **Approval binding** — single-use hashed approval token bound to workspace, permission snapshot, and manifest hash; hash/permission drift → 409.
3. **CredentialStore** — interface + encrypted file fallback under `~/.hive/connector/` (or `HIVE_CONNECTOR_HOME`); threat model documented in source; credentials never printed.
4. **Secret exclusion** — filename denylist + content patterns + size limits; fail-closed on scan error/uncertain; exclusions reported without secret contents.
5. **Remove / clear / disconnect / revoke** — soft-delete item; clear workspace context; disconnect revokes credential + marks context `revoked`; workspace revoke marks context `revoked` and blocks sync.
6. **Read-only Git** — fixed allowlisted `git` args, `GIT_TERMINAL_PROMPT=0`, `core.hooksPath=/dev/null`, no shell; skip-with-reason when unavailable/unsafe.

## 4. Eye UI

`IdentityConsole` extended with per-workspace:

- Refresh sync status + active context list (inactive/revoked hidden)
- Remove item / clear context
- Existing revoke/disable (revocation clears active context presentation)

Credentials never shown. Eye still has no database access.

## 5. Connector CLI

`enroll`, `connect --root`, `preview`, `sync [--approve] [--delete …]`, `status`, `disconnect`

## 6. Tests and verification results

Commands run (exact outcomes):

| Command                                                | Result                                  |
| ------------------------------------------------------ | --------------------------------------- |
| `pnpm build`                                           | pass (9 packages)                       |
| `pnpm typecheck`                                       | pass (14 turbo tasks)                   |
| `pnpm test`                                            | pass (all workspace unit/package tests) |
| `pnpm lint`                                            | pass                                    |
| `pnpm format` / `pnpm format:check`                    | pass                                    |
| `pnpm db:migrate`                                      | pass (`0002_majestic_kid_colt.sql`)     |
| `HIVE_INTEGRATION=1 pnpm --filter @hive/hive-api test` | **pass — 10/10 tests**                  |

Notable suites:

- `@hive/hive-connector` — **8 passed** (CredentialStore, secrets, path safety, git allowlist)
- `@hive/domain` context helpers — permission + stable manifest hash
- `context.integration.test.ts` — **2 passed**: approval binding / deletion manifest / permissions / revoke; disconnect semantics
- `identity.integration.test.ts` — still passes (M1 regression)
- `app.test.ts` + `workflow.integration.test.ts` — M0 regression covered under same hive-api run

## 7. Remaining limitations (after 2.1 hardening)

- OS keychain/`keytar` adapter not wired; encrypted file fallback is the default (documented threat model).
- Content secret detection is high-confidence regex only (not a full secret scanner).
- Git capture is status/branch only; no history, diff, or remote fetch.
- Eye has no in-browser “disconnect connector” button (CLI disconnect; revoke is admin kill switch) — guidance added in UI.
- No graph/LLM/embeddings/agents (explicitly out of scope).

See also `docs/development/milestone-2.1-hardening.md`.

## 8. Commit / push

Committed as `feat: add secure workspace context capture` (Milestone 2 + 2.1). Blueprint (`docs/product/…`) unchanged.
