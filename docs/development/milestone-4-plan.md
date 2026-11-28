# Milestone 4 Plan — Deterministic Lexical Retrieval

## Baseline

- HEAD: `82d7249` — shared project context model
- No amend/rebase; no commit/push in this milestone

## Security invariants (preserved)

1. Authenticate before search; never trust client workspace/project IDs.
2. Search corpus = union of:
   - **Workspace-local**: active items in workspaces the user can access (org membership → workspace), workspace `active`.
   - **Project-shared discovery**: only rows that pass `isShareDiscoverable` (share active, source active, workspace active, `shareToProject`) **and** `user_removed_at IS NULL`.
3. Project membership alone does **not** expose private workspace-local items from other workspaces unless those items are eligible shared.
4. Sticky `user_removed_at` never appears in search; search never restores shares.
5. No secrets/credentials in results; content snippets capped; queries not logged raw.
6. Parameterized queries only.

## Corpus decision (no parallel model)

Reuse `workspace_context_items` + eligibility joins. For project-scoped search, only include items reachable via eligible `project_context_shares`. For workspace-scoped search, require workspace access and active local items.

Default project search: **eligible shared items only** (preserves M3 semantics). Optional `workspaceId` filter: if caller has workspace access, also search that workspace’s active local items (or only that workspace).

Simplest secure default:

- `GET /api/v1/projects/:projectId/context/search` — search **eligible project-shared** context only.
- `GET /api/v1/workspaces/:workspaceId/context/search` — search **workspace-local active** context for callers with workspace access.

Both use the same ranking helper.

## Ranking (deterministic)

Normalize query → tokens (lowercase, alphanumeric+underscore, max N tokens).

Score for each candidate text field (`relativePath` as “title”, `contentText` as “body”):

| Signal                          | Points                  |
| ------------------------------- | ----------------------- |
| Exact phrase in title (path)    | +100                    |
| Exact phrase in body            | +40                     |
| Each distinct term in title     | +15                     |
| Each distinct term in body      | +5                      |
| Term frequency in body (capped) | +min(count, 5) per term |

Tie-break: higher score → lower `contextItemId` (UUID ascending) for stability.

No randomness. Documented + unit-tested.

## API

Query validation: trim; reject empty/whitespace; max 200 chars; limit 1–50 (default 20); offset ≥ 0.

Response: results with id, type, projectId, workspaceId/name, relativePath, contentHash, score, matchReasons[], optional capped snippet (only if content exposure rules allow — shared uses `canExposeSharedContent`; workspace-local uses same permission flags on workspace).

## Schema

No new tables if `ILIKE`/`position` on existing columns suffices for M4 scale. Optional trigram later — out of scope. **No migration** unless needed; use in-app filter after authorized candidate fetch for correctness first, with SQL `ILIKE` filters for candidate narrowing.

Strategy: load authorized candidates (Drizzle parameterized), score in TypeScript for deterministic ranking (testable, no SQL injection). Bound candidate scan with status filters at SQL level.

## Eye

Minimal search box on project (and optionally workspace) section: query, loading/empty/error, result list with provenance, link to existing detail APIs.

## Out of scope

Embeddings, vectors, graph, LLM, agents, Temporal, external search.
