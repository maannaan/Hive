# Milestone 5 completion report — Context Query and Evidence Layer

## 1. Architecture

```
Eye → POST …/context/query → Context Query Service
  → M4 searchProjectSharedContext / searchWorkspaceLocalContext
  → mapSearchResultsToEvidence
  → ContextQueryResponse (schemaVersion context_evidence.v1)
```

M4 retrieval is unchanged. M5 only wraps and maps.

## 2. API contracts

| Method | Path                                            | Auth                             |
| ------ | ----------------------------------------------- | -------------------------------- |
| POST   | `/api/v1/projects/:projectId/context/query`     | user + project access (via M4)   |
| POST   | `/api/v1/workspaces/:workspaceId/context/query` | user + workspace access (via M4) |

**Request:** `{ query, limit?, offset?, filters?: { itemType?, sourceWorkspaceId? } }`
Same bounds as M4 (query ≤ 200, limit 1–50, offset ≤ 10_000).

**Response:** `schemaVersion`, `evidence[]`, `total`, `limit`, `offset`, `normalizedQuery`, `tokenCount`, `bounds`.

**bounds:** `{ candidateCap: 5000, maxQueryLength: 200, maxLimit: 50, maxSnippetLength: 240, completeness: "bounded_candidate_window" }` — does not claim global completeness.

## 3. Evidence reference design

`evidenceRef`: `{ contextItemId, scope: project_shared|workspace_local, shareId? }`
Not a capability token; future use must reauthorize (existing get/shared-context paths return 404/403 when ineligible).

## 4. Provenance

From M4 hits only: `projectId`, `workspaceId`, `workspaceName`, `itemType`, `relativePath`, `contentHash`. Title = relativePath. Snippet only if M4 exposed one. Score/matchReasons copied without reinterpretation.

## 5. Authorization / lifecycle

Delegated entirely to M4. Sticky removal, disconnect, private workspace exclusion, cross-tenant denial preserved. Verified by integration tests against query + shared-context get.

## 6. Files changed

**New:** contracts/evidence, domain/evidence (+tests), services/context-query, routes/context-query, context-query.integration.test, M5 plan/completion docs
**Touched:** app.ts register; contracts/domain index; Eye api-client + minimal evidence UI
**Not modified:** M4 `services/retrieval.ts` ranking/authz logic

## 7. Tests

- Domain unit: mapping, duplicates, bounds metadata
- Integration: auth, cross-tenant, private exclusion, sticky/disconnect, provenance, M4 score parity, determinism, validation, no contentText field

## 8. Verification

| Command                              | Result                              |
| ------------------------------------ | ----------------------------------- |
| `pnpm db:migrate`                    | pass                                |
| `HIVE_INTEGRATION=1 … hive-api test` | **18/18** (M4 suite unchanged + M5) |
| `pnpm build`                         | pass                                |
| `pnpm typecheck`                     | pass                                |
| `pnpm test`                          | pass                                |
| `pnpm lint`                          | pass                                |
| `pnpm format:check`                  | pass                                |

## 9. Limitations

- `total` is within M4’s 5k candidate window (`bounded_candidate_window`).
- Evidence is ephemeral response data (no persistence).
- Org-member workspace ACL model unchanged (deferred architectural decision).
- No dedicated “resolve evidence” endpoint; reauth via existing context/share getters.
- Sticky project-share removal does not revoke workspace-local `GET /context/:id` for org members (pre-existing ACL; documented in M5 security audit).

## 10. Git

Branch `feat/m5-context-query-evidence` from `0161c6e`. Not committed / not pushed until requested.
