# M5 Final Security & Contract Audit

**Branch:** `feat/m5-context-query-evidence`
**Frozen M4:** `0161c6e` (`retrieval.ts` diff empty)
**Date:** 2026-11-29

## Trace

`requireUserAuth` → Zod body → `queryProject/WorkspaceContextEvidence` → **M4** `search*` → `mapSearchResultsToEvidence` → typed response. No alternate SQL.

## Critical checks (inspection)

| #   | Check                           | Verdict                                                                                 |
| --- | ------------------------------- | --------------------------------------------------------------------------------------- |
| 1   | Bypass M4 authz/eligibility     | **Pass** — only calls M4 search helpers                                                 |
| 2   | Evidence ref as bearer          | **Pass** — no token semantics; IDs only                                                 |
| 3   | Reauth on inspect               | **Pass** — inspect uses existing getters that re-check access/eligibility               |
| 4   | Sticky/delete/disconnect/revoke | **Pass** (query + share get); see Low note on workspace-local get                       |
| 5   | Provenance from M4 only         | **Pass**                                                                                |
| 6   | No content amplification        | **Pass** — no `contentText`; snippet only if M4 returned                                |
| 7–8 | Bounded completeness            | **Pass** — `bounds.completeness: bounded_candidate_window`, candidateCap 5000           |
| 9   | Logging                         | **Pass** — POST body (not URL); `query`/`snippet` in redact keys; URL redaction from M4 |
| 10  | Error leakage                   | **Pass** — DomainError mapping; Zod → generic validation                                |
| 11  | Eye text rendering              | **Pass** — React text nodes                                                             |
| 12  | No alternate retrieval          | **Pass** — no new DB queries in M5 service                                              |

## Findings

### L1 — Low — Documented ACL interaction (not an M5 regression)

After sticky project-share removal, `GET /api/v1/context/:contextItemId` may still succeed for org members with workspace access. Sticky opt-out is project-discovery scoped; workspace-local get is the pre-existing org-member ACL model. M5 query and shared-context get correctly exclude. Do not change ACL in M5.

### L2 — Low — Regression coverage (addressed)

Added integration case covering: delete → getContextItem 404; disconnect → getContextItem 404; sticky remove → share get 404 + query empty; stolen `contextItemId` / `shareId` cross-tenant 403; empty/no-match still returns `bounds.completeness: bounded_candidate_window`.

### Contract review (`context_evidence.v1`)

Stable and explicit enough for M5. No breaking change recommended.

- Required: type, evidenceRef, provenance, title, retrieval
- Optional: shareId (shared only), snippet
- Scope discriminates corpora
- Empty evidence: `evidence: []`, `total: 0`, bounds still present
- `total` is match count within M4 candidate window (documented via bounds)

## M4 preservation

- `retrieval.ts`: **0 lines changed** vs `0161c6e`
- No migrations / no new dependencies
- Sharing semantics unchanged

## Remediation

1. Added integration test: evidence refs after delete/sticky/disconnect + cross-tenant get + empty bounds.
2. No contract changes (no High/Critical issues).
3. L1 ACL note retained for future authorization-model review — not an M5 commit blocker.

## Verification (2026-11-29)

| Step                                                   | Result                              |
| ------------------------------------------------------ | ----------------------------------- |
| `pnpm db:migrate`                                      | Pass                                |
| `HIVE_INTEGRATION=1 pnpm --filter @hive/hive-api test` | **19/19** pass                      |
| `pnpm build`                                           | Pass                                |
| `pnpm typecheck`                                       | Pass                                |
| `pnpm test`                                            | Pass                                |
| `pnpm lint`                                            | Pass                                |
| `pnpm format:check`                                    | Pass (after prettier on audit docs) |

## Commit readiness

**Safe to commit.** No High/Critical findings. M4 `retrieval.ts` unchanged (0-line diff vs `0161c6e`). No migrations or new dependencies. Not committed or pushed.
