# Milestone 3 completion report

## 1. Baseline

- HEAD before M3 work: `4174b37d32663edf3c4af0e422c050b5c99c5f8f`
- Blueprint unchanged
- **Not committed. Not pushed.**

## 2. Files changed (high level)

- Plan: `docs/development/milestone-3-plan.md`
- Schema/migration: `packages/database/src/schema.ts`, `drizzle/0003_lush_xorn.sql`
- Domain: `shareToProject`, `project-context` discoverability helpers
- Contracts: `packages/contracts/src/project-context.ts` + permissions schema
- API: `apps/hive-api/src/services/project-context.ts`, `routes/project-context.ts`, lifecycle hooks in context/workspaces
- Eye: shared project context panel + `shareToProject` toggle
- Tests: `project-context.integration.test.ts`, domain unit tests

## 3. Database migration

`packages/database/drizzle/0003_lush_xorn.sql`:

- Enum `project_share_status` (`active|removed|stale`)
- Table `project_context_shares` (project/workspace/source item FKs, denormalized type/key/path/hash, status)
- Unique `(project_id, source_context_item_id)`
- Workspace permissions default JSON includes `shareToProject: false`

No content duplication — shares are references only.

## 4. Permission model

New workspace flag **`shareToProject`** (default false).

| Concept         | Rule                                                                                  |
| --------------- | ------------------------------------------------------------------------------------- |
| Workspace-local | `workspace_context_items` (connector sync)                                            |
| Project-shared  | `project_context_shares` when opted in                                                |
| Discovery       | Only if share `active` + source item `active` + workspace `active` + `shareToProject` |

- Project membership alone does **not** expose all local context
- Document/config bodies on get still require live `shareFiles`
- Enabling `shareToProject` backfills/resurrects eligible shares; disabling marks them `removed`

## 5. APIs

| Method | Path                                                      | Auth                                 |
| ------ | --------------------------------------------------------- | ------------------------------------ |
| GET    | `/api/v1/projects/:projectId/shared-context?limit&offset` | user + project access                |
| GET    | `/api/v1/projects/:projectId/shared-context/:shareId`     | user + project access + discoverable |
| DELETE | `/api/v1/projects/:projectId/shared-context/:shareId`     | user + project write                 |
| GET    | `/api/v1/projects/:projectId/shared-context-status`       | user + project access                |

Inaccessible/stale/removed shares return **404** (no leakage).

## 6. Lifecycle

| Event                          | Effect                        |
| ------------------------------ | ----------------------------- |
| Sync upsert + `shareToProject` | Upsert/refresh share `active` |
| Sync/delete/clear local item   | Share → `removed`             |
| Explicit remove-from-sharing   | Share → `removed`             |
| Disconnect / revoke / disable  | Shares → `stale`              |
| `shareToProject` off           | Shares → `removed`            |

## 7. Tests and verification (executed)

| Command                                                | Result                      |
| ------------------------------------------------------ | --------------------------- |
| `pnpm build`                                           | pass                        |
| `pnpm typecheck`                                       | pass                        |
| `pnpm test`                                            | pass                        |
| `pnpm lint`                                            | pass                        |
| `pnpm format:check`                                    | pass                        |
| `pnpm db:migrate`                                      | pass (`0003_lush_xorn.sql`) |
| `HIVE_INTEGRATION=1 pnpm --filter @hive/hive-api test` | **pass — 12/12**            |

Integration coverage includes cross-workspace discovery within project, cross-org denial, provenance, hash update, remove-from-sharing, disconnect→stale, clear/delete, revoke, invalid UUID → 400.

## 8. Known limitations / security notes

- List pagination filters eligibility in memory then slices (correct totals; fine for M3 scale; not DB-level pagination). See M3.1.
- Sticky user removal + explicit reshare addressed in Milestone 3.1 (`user_removed_at`, `POST …/reshare`). See `docs/development/milestone-3.1-hardening.md`.
- No semantic search, graph, embeddings, or LLM authorization (out of scope).
- Existing Postgres FK name truncation NOTICE on migrate is benign.
