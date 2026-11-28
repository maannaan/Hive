# Milestone 4 completion report — Deterministic Lexical Retrieval

## 1. What was implemented

Authorized, deterministic lexical search over existing Hive context:

- **Project shared search**: eligible `project_context_shares` only (same discoverability rules as M3/M3.1)
- **Workspace-local search**: active items in an accessible, active workspace
- Domain ranking helpers with documented, testable scoring and stable tie-breaks
- Minimal Eye search UI (query + loading/empty/error + provenance) via Hive API client
- No new tables, no embeddings/vectors/LLM, no parallel context model

## 2. API endpoint and request/response shape

| Method | Path                                             | Auth                    |
| ------ | ------------------------------------------------ | ----------------------- |
| GET    | `/api/v1/projects/:projectId/context/search`     | user + project access   |
| GET    | `/api/v1/workspaces/:workspaceId/context/search` | user + workspace access |

**Query**

- `q` (required): search string, max 200 chars
- `limit` (1–50, default 20), `offset` (≥0, default 0)
- `itemType` (optional)
- `sourceWorkspaceId` (optional; project search filter)

**Response**

```json
{
  "results": [
    {
      "contextItemId": "uuid",
      "shareId": "uuid",
      "projectId": "uuid",
      "sourceWorkspaceId": "uuid",
      "sourceWorkspaceName": "…",
      "itemType": "document",
      "relativePath": "docs/alpha-plan.md",
      "contentHash": "…",
      "corpus": "project_shared",
      "score": 160,
      "matchReasons": ["exact_phrase_title", "term_body"],
      "snippet": "…"
    }
  ],
  "total": 2,
  "limit": 20,
  "offset": 0,
  "normalizedQuery": "alpha",
  "tokenCount": 1
}
```

`shareId` is present only for `project_shared` corpus. Snippets are capped and gated by `canExposeSharedContent`.

## 3. Ranking algorithm and tie-breaking

Implemented in `packages/domain/src/retrieval.ts`:

| Signal                                            | Points |
| ------------------------------------------------- | -----: |
| Exact phrase in title (`relativePath` / item key) |   +100 |
| Exact phrase in body (`contentText`)              |    +40 |
| Each distinct term in title                       |    +15 |
| Each distinct term in body                        |     +5 |
| Body term frequency (per term, capped at 5)       | +count |

Only score > 0 results are returned. Sort: **score descending**, then **`contextItemId` ascending** (UUID string compare). No randomness.

Query normalization: trim, collapse whitespace, lowercase; extract distinct `[a-z0-9_]+` tokens (max 32). Empty / whitespace-only / symbol-only / over-long → `VALIDATION_ERROR` (400).

Scoring runs in TypeScript over an authorized candidate set (no user SQL interpolation).

## 4. Authorization and lifecycle protections

- Authenticate before search; server enforces project/workspace access (client IDs not trusted for authz).
- Project search corpus = discoverable shares only (`isShareDiscoverable` + sticky `userRemovedAt`).
- Private workspace-local items are **not** exposed via project search merely because the caller is a project member.
- Excluded: deleted items, removed/stale shares, sticky user removals, disconnected/revoked/inactive workspaces, `shareToProject` disabled.
- Logger redacts `q` / `query` / `normalizedQuery` / `snippet` / `contentText` object keys **and** embeds in `req.url` query strings via `redactSensitiveQueryParams`.
- Search loads truncated body previews only (`left(content_text, 32 KiB)`); body scoring requires `canExposeSharedContent`.
- Candidate scan hard-capped at **`MAX_SEARCH_CANDIDATES = 5_000`** (ordered by context item id). Returned `total` is the match count **within that capped candidate set**, not a guarantee over an unbounded corpus.
- `GET /api/v1/projects/:projectId/context` uses the same `isShareDiscoverable` eligibility as shared-context list/search (H4).

## 5. Database migrations

**None.** Existing `workspace_context_items` + `project_context_shares` suffice.

## 6. Files changed

**New**

- `packages/domain/src/retrieval.ts`, `retrieval.test.ts`
- `packages/contracts/src/retrieval.ts`
- `apps/hive-api/src/services/retrieval.ts`
- `apps/hive-api/src/retrieval.integration.test.ts`
- `docs/development/milestone-4-plan.md`
- `docs/development/milestone-4-completion-report.md`

**Updated**

- Domain/contracts exports; `isShareDiscoverable` honors `userRemovedAt`
- Routes: project-context + context search endpoints
- Eye: `api-client` search helpers + minimal search UI
- Observability: redaction keys for search fields

## 7. Tests added

- Domain unit: query normalization, scoring, tie-break, snippets, sticky discoverability
- Integration (`retrieval.integration.test.ts`): auth success/401, workspace isolation, private exclusion, sticky removal after refresh, disconnect/revoke/delete exclusion, query validation, pagination, deterministic ranking, empty results, SQL injection safety, provenance

## 8. Exact verification results

With `set -a && source .env && set +a`:

| Command                                                | Result                                                   |
| ------------------------------------------------------ | -------------------------------------------------------- |
| `pnpm db:migrate`                                      | pass (no new migrations)                                 |
| `HIVE_INTEGRATION=1 pnpm --filter @hive/hive-api test` | **pass — 17/17** (includes H4 cross-surface eligibility) |
| `pnpm build`                                           | pass                                                     |
| `pnpm typecheck`                                       | pass                                                     |
| `pnpm test`                                            | pass (integration skipped without `HIVE_INTEGRATION`)    |
| `pnpm lint`                                            | pass                                                     |
| `pnpm format:check`                                    | pass (after Prettier on M4 files)                        |

## 9. Known limitations

- Authorized candidates are scored in memory after a **5,000-row cap**; `total` reflects matches inside that cap only.
- Body text used for ranking/snippets is truncated to 32 KiB per candidate.
- Project search does not union private workspace-local content (intentional).
- No cursor-based pagination (offset/limit matches existing shared-context APIs).
- Snippets omitted when content exposure permissions disallow body.
- Workspace-local APIs remain reachable to org members who know a workspace ID (existing ACL model; not changed in M4 — defer to a future authorization-model review).

## 10. Git status

Recorded at completion of M4 implementation (pre-commit). See current `git log -1` after checkpoint commit.
