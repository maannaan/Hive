# M6 Security Review — Context Assembly

**Branch:** `feat/m6-context-assembly`
**Base:** `371da52`
**Date:** 2026-11-29

## Trace

`requireUserAuth` → Zod (scope-pure body) → `require*Access` → per-ref existing getters → pack. No new retrieval SQL.

## Checks

| Check                  | Verdict                                                              |
| ---------------------- | -------------------------------------------------------------------- |
| Bypass M4/M5 authz     | **Pass** — uses `getSharedProjectContext` / `getContextItem`         |
| Refs as bearer tokens  | **Pass** — reauth every item                                         |
| Sticky project removal | **Pass** — project assemble omits `unavailable`                      |
| Delete / disconnect    | **Pass** — omit `unavailable`                                        |
| Cross-tenant           | **Pass** — route 403 or omit `unavailable`; no body leak             |
| Hash mismatch          | **Pass** — omit `content_changed`; no unverified content             |
| No silent truncation   | **Pass** — omit `bounds_exceeded`                                    |
| Provenance             | **Pass** — from authorized inspection only                           |
| Logging                | **Pass** — `contentText`, `evidence`, `expectedContentHash` redacted |
| L1 ACL unchanged       | **Pass** — documented acceptance                                     |
| `retrieval.ts`         | **Pass** — empty diff vs `371da52`                                   |

## Findings

None High/Critical/Medium.

### Remaining limitations

- Org-member workspace ACL (L1) still allows workspace-local assemble of sticky-removed project shares when scoped `workspace_local`.
- Packs are ephemeral (not persisted).
- Omission reason `unavailable` collapses existence/authz/lifecycle by design.

## Commit readiness

Safe to commit after verification pass. Not committed/pushed in this task.
