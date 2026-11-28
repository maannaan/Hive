# Milestone 3 Plan — Shared Project Context Model

## Verified base

- HEAD: `4174b37d32663edf3c4af0e422c050b5c99c5f8f` (M2 + 2.1)
- Blueprint: leave untouched
- No commit/push until explicitly requested

## Distinctions

| Layer                         | Meaning                                                                                                                |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| **Workspace-local context**   | `workspace_context_items` captured by connector sync; may include capped `contentText`                                 |
| **Project-shared context**    | `project_context_shares` — derived **references** to local items opted into project discovery (no content copy)        |
| **Project discovery results** | API/UI view of **eligible** shares only: share `active` + source item `active` + workspace `active` + `shareToProject` |

## Permission extension (smallest change)

Add workspace flag `shareToProject` (default **false**).

| Flag                                               | Role                                                             |
| -------------------------------------------------- | ---------------------------------------------------------------- |
| `allowInboundSync` / `shareContext` / `shareFiles` | Unchanged (capture)                                              |
| **`shareToProject`**                               | Opt-in: active local items become eligible for project discovery |

Implications:

- Project membership alone does **not** expose workspace content.
- Turning `shareToProject` on backfills share rows for current active items.
- Turning it off marks that workspace’s shares `removed` (not discoverable).
- Document/config **bodies** on get still require live `shareFiles` on the source workspace.

## Schema

`project_context_shares`:

- `organization_id`, `project_id`, `source_workspace_id`, `source_context_item_id`
- `item_type`, `source_item_key`, `relative_path` (denormalized for lists; only returned when eligible)
- `content_hash` (tracks source version)
- `status`: `active` \| `removed` \| `stale`
- unique `(project_id, source_context_item_id)`

No content duplication.

## APIs (user bearer)

- `GET /api/v1/projects/:projectId/shared-context?limit&offset` — eligible discovery list
- `GET /api/v1/projects/:projectId/shared-context/:shareId` — detail + provenance (+ content if authorized)
- `DELETE /api/v1/projects/:projectId/shared-context/:shareId` — remove from sharing (write role)
- `GET /api/v1/projects/:projectId/shared-context-status` — counts / workspace breakdown

## Lifecycle

| Event                                   | Share effect                                |
| --------------------------------------- | ------------------------------------------- |
| Sync upsert (and `shareToProject`)      | Upsert share `active`, refresh hash/path    |
| Sync/delete/clear local item            | Share → `removed`                           |
| Source hash update                      | Refresh hash; stay `active` if still shared |
| Disconnect / revoke / disable workspace | Shares → `stale`                            |
| `shareToProject` disabled               | Shares → `removed`                          |
| Explicit DELETE share                   | Share → `removed`                           |

Discovery never returns non-eligible rows (no stale/removed leakage).

## Eye

Project section: shared context list, source workspace, type, status, provenance; remove-from-sharing. Distinct from workspace-local context. No fake disconnect control.

## Out of scope

Graph DB, embeddings, LLM, agents, MCP/A2A, workspace write, new credential stores.
