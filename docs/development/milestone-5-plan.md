# Milestone 5 Plan — Context Query and Evidence Layer

## Baseline

- Frozen HEAD: `0161c6e` — M4 deterministic retrieval
- Branch: `feat/m5-context-query-evidence`
- **Do not modify M4 retrieval, ranking, or eligibility behavior**

## Architecture

```
Eye → POST .../context/query → Context Query Service
  → M4 searchProjectSharedContext / searchWorkspaceLocalContext
  → mapToContextEvidence (deterministic)
  → ContextQueryResponse (versioned)
```

M5 wraps M4 only. No second SQL path. No duplicate `isShareDiscoverable`.

## Contracts

- `POST /api/v1/projects/:projectId/context/query`
- `POST /api/v1/workspaces/:workspaceId/context/query`
- Body: `{ query, limit?, offset?, filters?: { itemType?, sourceWorkspaceId? } }`
- Same validation bounds as M4 (200 char query, limit 1–50, offset ≤ 10_000)
- Response: `schemaVersion: "context_evidence.v1"`, evidence[], pagination, `bounds` metadata (candidateCap 5000, completeness `bounded_candidate_window`)

## Evidence mapping

Map each M4 search hit → typed evidence. Preserve score/matchReasons. Title from `relativePath`. Snippet only if M4 returned one. No full body. Duplicates: first `contextItemId` wins (stable).

## Integration points (minimal)

- New: contracts, domain mapper, service, routes module, Eye client/UI, tests, docs
- Touch: `app.ts` route registration; Eye console for minimal query panel
- Do **not** edit `services/retrieval.ts` ranking/authz logic

## Invariants

Authorization/lifecycle remain M4’s. Evidence refs are not capability tokens. Logs: no query/snippet in body paths (POST helps); keep observability redaction.
