# M4 Security & Correctness Audit

**Scope:** Uncommitted M4 deterministic lexical retrieval (baseline HEAD `82d7249`)  
**Method:** Source inspection of HTTP → auth → candidate selection → ranking → response; cross-check against tests and completion report.  
**Date:** 2026-11-29

---

## Trace summary (request path)

1. `GET .../context/search` → `requireUserAuth` (Bearer) → Zod `ContextSearchQuerySchema`
2. `assertSearchQueryPresent` + service `normalizeSearchQuery`
3. `requireProjectAccess` / `requireWorkspaceAccess` (org membership via project/workspace)
4. Load candidates (Drizzle `eq` joins; **no user query in SQL**)
5. Filter eligibility (`isShareDiscoverable` + `userRemovedAt`) / active workspace items
6. In-memory `scoreLexicalMatch` → sort → paginate → serialize

Authz for project vs workspace search is independent and server-side. Client `sourceWorkspaceId` only filters already-authorized rows (cannot escalate).

---

## Findings

### H1 — High — Confirmed vulnerability: raw search query logged in request URL

|                 |                                                                                                                                                                            |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Where**       | Fastify default request logging via `buildApp` (`apps/hive-api/src/app.ts`); observed in integration runs as `req.url` containing `?q=...`                                 |
| **Why**         | Completion report claims `q` redaction; pino path redaction of key `q` does **not** rewrite query strings inside `url`. Sensitive terms in searches are persisted in logs. |
| **Evidence**    | Prior test logs: `"url":"/api/v1/projects/.../context/search?q=alpha&limit=20..."`. Redact paths only match object keys named `q`, not URL substrings.                     |
| **Remediation** | Serialize/redact `q` (and similar) in logged request URLs in observability/Fastify logging.                                                                                |

### H2 — High — Confirmed risk: unbounded in-memory retrieval of full `contentText`

|                 |                                                                                                                                                                                                                                                                                                                                                                        |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Where**       | `searchProjectSharedContext` / `searchWorkspaceLocalContext` in `apps/hive-api/src/services/retrieval.ts`                                                                                                                                                                                                                                                              |
| **Why**         | Every search selects full item rows including `contentText` (sync allows up to 256 KiB × up to 5000 items per workspace; multiple workspaces per project). `total` requires scoring the full eligible set. A caller can repeatedly force large transfers + CPU. Same class of load exists on M3 list joins, but search **requires** body for ranking, amplifying cost. |
| **Evidence**    | `.select({ share, item, workspace })` / `.select()` with no column projection, no body truncation, no candidate cap.                                                                                                                                                                                                                                                   |
| **Remediation** | (a) Project only needed columns; (b) truncate body used for score/snippet (e.g. 32 KiB); (c) SQL-prefilter `status` / `userRemovedAt`; (d) hard candidate cap with documented limitation on `total` when truncated. No search engine.                                                                                                                                  |

### H3 — High — Confirmed vulnerability: body match when content must not be exposed

|                 |                                                                                                                                                                                                                                         |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Where**       | `searchProjectSharedContext` / `searchWorkspaceLocalContext` scoring loop; `canExposeSharedContent` used only for snippets                                                                                                              |
| **Why**         | If `shareFiles` is turned off after documents were synced/shared, shares can remain discoverable while snippets are suppressed — but body is still scored. Result membership leaks that a secret term appears in non-exposable content. |
| **Evidence**    | Score uses `row.item.contentText` unconditionally; snippet gated separately.                                                                                                                                                            |
| **Remediation** | Score body (and build snippets) only when `canExposeSharedContent` is true; otherwise title/path only.                                                                                                                                  |

### H4 — High — Confirmed (adjacent): sticky removal bypass via non-search endpoint

|                 |                                                                                                                                                                                                                                                                           |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Where**       | `listProjectContext` in `apps/hive-api/src/services/context.ts` (`GET /api/v1/projects/:projectId/context`)                                                                                                                                                               |
| **Why**         | Lists active items from `shareToProject` workspaces **without** consulting `project_context_shares` or `userRemovedAt`. Sticky-removed shared items remain visible/listable here. M4 search respects sticky removal; this alternate path undermines the sticky invariant. |
| **Evidence**    | Filter is only `shareToProject` on workspace permissions; no share-row join.                                                                                                                                                                                              |
| **Remediation** | **Architectural decision:** either align this endpoint with share discoverability (share table + sticky), or remove/deprecate it in favor of shared-context APIs. **Do not guess — needs human approval.**                                                                |

### M1 — Medium — Confirmed: `offset` unbounded

|                 |                                                                                                    |
| --------------- | -------------------------------------------------------------------------------------------------- |
| **Where**       | `ContextSearchQuerySchema` (`packages/contracts/src/retrieval.ts`)                                 |
| **Why**         | `offset` has `min(0)` only. Extreme offsets still force full candidate load/score then empty page. |
| **Remediation** | Cap offset (e.g. 10_000) in Zod schema.                                                            |

### M2 — Medium — Potential: completion report overstates logging safety

|                 |                                                                |
| --------------- | -------------------------------------------------------------- |
| **Where**       | `docs/development/milestone-4-completion-report.md` §4         |
| **Why**         | Claims logger redacts `q`; ineffective for URL embedding (H1). |
| **Remediation** | Fix H1; correct docs.                                          |

### M3 — Medium — Potential: substring / short-token ranking quirks

|                 |                                                                                                                                                                                     |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Where**       | `scoreLexicalMatch` (`packages/domain/src/retrieval.ts`)                                                                                                                            |
| **Why**         | `includes()` matches substrings (`cat` ⊂ `category`); phrase+term double-count when phrase equals a token. Documented behavior, not authz failure; can surprise.                    |
| **Remediation** | Keep documented; add unit tests for substring and repeated-term dedupe (partially present). Optional word-boundary matching is a ranking design change — not required for security. |

### L1 — Low — Potential: no API rate limiting on search

|                 |                                                                                                                                                                    |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Where**       | Hive API generally                                                                                                                                                 |
| **Why**         | No existing rate-limit middleware; search amplifies cost (H2). Adding a new system is out of scope unless required; bounds (H2) are the M4-appropriate mitigation. |
| **Remediation** | Bound candidates/body; defer platform rate limits.                                                                                                                 |

### L2 — Low — Residual: snippets of authorized syncable text

|                 |                                                                                                                                                                                         |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Where**       | Snippet builder + Eye (text nodes, no `dangerouslySetInnerHTML`)                                                                                                                        |
| **Why**         | Authorized content may still contain secrets the connector failed to strip. Eye currently does not render snippets (paths/scores only) — good. HTML is escaped by React text rendering. |
| **Remediation** | Keep text-only UI; rely on connector secret scanning (pre-existing).                                                                                                                    |

### L3 — Low — Org membership model vs “private workspace”

|                 |                                                                                                                                                                                                                                    |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Where**       | `requireWorkspaceAccess`                                                                                                                                                                                                           |
| **Why**         | Org members can call workspace-local search for any workspace ID in the org. “Private” in M3/M4 means not project-shared, not hidden from org peers who know the workspace ID. Project search correctly excludes non-shared items. |
| **Remediation** | Document; no M4 change unless product wants finer ACLs (future).                                                                                                                                                                   |

---

## Authorization matrix (verified by inspection + existing tests)

| Attack                                 | Project search                            | Workspace search                                        |
| -------------------------------------- | ----------------------------------------- | ------------------------------------------------------- |
| Missing auth                           | 401                                       | 401                                                     |
| Cross-org projectId                    | 403                                       | n/a                                                     |
| Cross-org workspaceId                  | n/a                                       | 403                                                     |
| `sourceWorkspaceId` of unauthorized WS | Empty filter only (no escalate)           | Empty if ≠ path id                                      |
| Private WS item via project search     | Excluded                                  | Visible only via that WS search if caller has WS access |
| Sticky `userRemovedAt`                 | Excluded                                  | N/A (local corpus)                                      |
| SQL / `%` `_` in `q`                   | Not used in SQL; literal in JS `includes` | Same                                                    |

---

## Ranking vs documentation

Documented weights match `scoreLexicalMatch` implementation. Tie-break `compareSearchResults` is score desc, `stableId` asc. Integer scores only. Tokens deduped via `Set`. Gaps: equal-score integration coverage; body-gated scoring (H3).

---

## Architectural decision required

**H4:** Should `GET /api/v1/projects/:projectId/context` be tightened to share-table + sticky eligibility (align with M3.1/M4), or left as a coarser shareToProject inventory?

No code change for H4 until approved.

---

## Remediations applied (in-scope)

1. **H1** — `redactSensitiveQueryParams` + req serializer in `@hive/observability`
2. **H2** — Column projection, `left(content_text, 32 KiB)`, SQL status/`userRemovedAt` filters, **`MAX_SEARCH_CANDIDATES = 5_000`**. Response `total` counts matches only within that capped candidate set (ordered by item id), not an unbounded full-corpus total.
3. **H3** — Body used for score/snippet only when `canExposeSharedContent`
4. **M1** — `offset` max 10_000 in contracts
5. Adversarial unit + integration tests added
6. **M2** — Completion report logging note corrected

## H4 resolution

**Decision:** Align `listProjectContext` with share-table + `isShareDiscoverable` (including sticky `userRemovedAt`).

**Status:** Implemented — project list, shared-context list, and project search share the same eligibility predicate. Regression covered in `project-context.integration.test.ts`.
