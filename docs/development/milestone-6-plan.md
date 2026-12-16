# Milestone 6 Plan — Authorized Context Assembly from Evidence

**Status:** Approved and implemented on `feat/m6-context-assembly`
**Baseline:** M5 `371da52` (`feat/m5-context-query-evidence`)
**Frozen M4 retrieval:** unchanged through M5/M6 (`apps/hive-api/src/services/retrieval.ts`)
**Locked behavior note:** No silent truncation — content that cannot fit per-item or total bounds is omitted (`bounds_exceeded`). Character counting = JS string length (UTF-16 code units).
**Date:** 2026-11-29

---

## Repository state at proposal time

| Item          | Value                                                       |
| ------------- | ----------------------------------------------------------- |
| Branch        | `feat/m5-context-query-evidence`                            |
| HEAD          | `371da52`                                                   |
| Upstream      | `origin/feat/m5-context-query-evidence` @ `371da52`         |
| Local `main`  | `0161c6e` (M4) — **does not contain M5**                    |
| Remote `main` | **absent** (only feature branch published)                  |
| Working tree  | clean (proposal file is the only intended new local change) |
| PR            | none observed                                               |

**Implication:** M5 is published on the feature branch only. Establishing remote `main` (merge/PR) is an ops/governance step **outside M6 scope**. Do not change branches or merge as part of this milestone’s proposal work.

---

## 1. Problem and goal

### Missing after M5

M5 returns typed `context_evidence.v1` hits: evidence references, provenance, retrieval score/reasons, and optional capped snippets. It does **not**:

- Inspect source content for a set of evidence refs in one authorized, bounded operation
- Assemble a deterministic, versioned context pack suitable for later intelligence layers
- Represent mixed accessible / inaccessible evidence with explicit omission reasons
- Enforce total content budgets when loading bodies (existing getters return full `contentText` up to sync limits)

Clients can today call `GET /api/v1/context/:itemId` or `GET /api/v1/projects/:projectId/shared-context/:shareId` one-by-one. That is insufficient as the system contract for M6 because bounds, ordering, partial-result semantics, and scope-correct inspection are not server-enforced as a single pack.

### Exact M6 outcome

Deliver a **deterministic Context Assembly** capability:

1. Accept an ordered list of M5 `evidenceRef` values (plus minimal provenance needed for verification).
2. Re-authorize and inspect each ref through **existing** Hive authorization/lifecycle paths (no alternate SQL corpus).
3. Return a versioned **context pack** with bounded content inclusion, preserved provenance, inclusion/omission outcomes, and explicit size bounds metadata.

**User-visible / API-level result:** Eye (and future callers) can turn an M5 query result into a bounded, auditable pack of authorized context text — without LLMs, agents, or new retrieval.

---

## 2. Proposed architecture

```
Eye / caller
  → POST …/context/assemble  (proposed)
  → Context Assembly Service
       1. Zod-validate request (refs, bounds)
       2. Require project or workspace access (route scope)
       3. Dedupe + deterministic order
       4. For each evidenceRef (scope-discriminated):
            project_shared  → existing getSharedProjectContext / share eligibility
            workspace_local → existing getContextItem / workspace access
       5. Apply content-exposure rules (canExposeSharedContent / workspace permissions)
       6. Enforce per-item + total pack budgets (omit on overflow)
       7. Emit context_pack.v1 { included[], omitted[], bounds, totals }
```

### Design principles

| Principle           | Rule                                                                                          |
| ------------------- | --------------------------------------------------------------------------------------------- |
| Wrap, don’t replace | Call existing service functions; **no new retrieval SQL**                                     |
| Refs are not tokens | Every inspection re-checks membership + lifecycle **now**                                     |
| Scope dictates path | `project_shared` never resolves via workspace-local get                                       |
| Deterministic       | Stable order, stable omission outcomes, no randomness                                         |
| Bounded             | Hard caps on item count, per-item chars, total chars                                          |
| Partial OK          | Inaccessible refs become omissions; do not fail the whole pack                                |
| Preserve M0–M5      | No M4 ranking changes; no sharing-semantic changes unless an explicitly approved security fix |

---

## 3. Evidence and authorization

### 3.1 Reference validation

Request evidence entries must include at least:

```ts
{
  evidenceRef: {
    contextItemId: uuid,          // required
    scope: 'project_shared' | 'workspace_local',  // required
    shareId?: uuid                // required when scope === project_shared
  },
  // Optional client-supplied provenance for integrity checks (see below)
  expectedContentHash?: string
}
```

Validation rules:

- UUID format for all IDs
- `project_shared` **requires** `shareId`
- `workspace_local` **rejects** `shareId` if present (or ignores and fails closed — prefer **reject**)
- Max N refs (see bounds)
- Duplicate `contextItemId`: keep first, omit later with reason `duplicate`

Evidence IDs / share IDs are **identifiers only**, never capabilities.

### 3.2 Re-authorization at inspection time

| Scope             | Authorized inspection path                                                | Eligibility                                                               |
| ----------------- | ------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| `project_shared`  | Reuse `getSharedProjectContext(db, userId, projectId, shareId)` semantics | `requireProjectAccess` + `isShareDiscoverable` (+ sticky `userRemovedAt`) |
| `workspace_local` | Reuse `getContextItem(db, userId, contextItemId)` semantics               | Active item + `requireWorkspaceAccess`                                    |

Assembly must **not** open a third code path that joins tables differently from these getters.

Optional integrity check: if `expectedContentHash` is supplied and the live item’s hash differs, omit with `content_changed` (still authorized, but stale relative to the evidence snapshot).

### 3.3 Lifecycle handling

| Condition                                               | Expected assemble outcome                                                 |
| ------------------------------------------------------- | ------------------------------------------------------------------------- |
| Deleted / revoked item                                  | Omit (`unavailable`)                                                      |
| Workspace disconnect (items revoked)                    | Omit (`unavailable`)                                                      |
| Sticky project-share removal (`user_removed_at`)        | Omit for `project_shared` via share get 404                               |
| Share stale / not discoverable                          | Omit (`unavailable`)                                                      |
| Cross-tenant / no membership                            | Project/workspace gate 403, or per-ref omit without existence leakage     |
| Content exposure denied (`shareFiles` / `shareContext`) | Include metadata/provenance; omit or null body with `content_not_exposed` |

Use a **small closed set of omission reasons** so logs/errors do not become an oracle for resource existence across tenants. Prefer collapsing authz/lifecycle misses to `unavailable` in the pack body; reserve HTTP 403/404 for route-level access failures (caller cannot assemble in this project/workspace at all).

### 3.4 Project-shared vs workspace-local

- **Project assemble route** accepts primarily `project_shared` refs for that `projectId`. Reject refs whose live share `projectId` does not match the route param.
- **Workspace assemble route** accepts `workspace_local` refs for that `workspaceId`. Reject items whose `workspaceId` does not match.
- Cross-scope mixing in one request: **disallow in M6** (keep routes scope-pure). Callers that need both run two assembles. This avoids L1 ambiguity inside a single pack.

### 3.5 Provenance preservation

Each included item carries provenance derived from **authorized inspection results**, not from untrusted client fields:

- `projectId`, `workspaceId`, `workspaceName` (when available), `itemType`, `relativePath`, `contentHash`, `scope`, `contextItemId`, `shareId?`
- Optionally echo M5 retrieval score/reasons only if the client resubmits them as **non-authoritative annotations** (label as `clientRetrieval` / do not treat as server truth). Prefer **not** requiring them for M6.

### 3.6 Partial results

**Allowed and preferred.** Response always includes:

- `included[]` — successfully authorized, exposure-applied items within bounds
- `omitted[]` — `{ evidenceRef, reason }`
- `bounds` + counters (`requested`, `included`, `omitted`, `charsUsed`)

Do not abort the entire request because one ref failed (except schema/auth on the route resource).

---

## 4. Context assembly bounds

Recommendations grounded in current Hive limits:

| Existing constant              | Value   | Relevance                                    |
| ------------------------------ | ------- | -------------------------------------------- |
| M5/M4 query `limit` max        | 50      | Upper bound on how many refs a query returns |
| M5 default `limit`             | 20      | Typical evidence page                        |
| M4 `MAX_SEARCH_SNIPPET_LENGTH` | 240     | Snippets already tiny; assemble loads bodies |
| M4 `MAX_SEARCH_BODY_CHARS`     | 32_768  | Scoring window — not a pack budget           |
| Sync `contentText` max         | 256 KiB | Storage max — **too large** for packs        |

### Proposed M6 hard limits

| Limit                                    | Proposed value                            | Rationale                                                                |
| ---------------------------------------- | ----------------------------------------- | ------------------------------------------------------------------------ |
| Max evidence refs per request            | **10**                                    | Stricter than query page; full text is costly; enough for a focused pack |
| Max content characters per included item | **4_096**                                 | ~1/8 of M4 scoring window; omit oversize items with `bounds_exceeded`    |
| Max total content characters in pack     | **16_384**                                | Hard stop across items; remaining refs omitted as `bounds_exceeded`      |
| Deterministic ordering                   | **Request order** after first-wins dedupe | Preserves M5 ranking if client passes evidence in score order            |
| Duplicate handling                       | First `contextItemId` wins                | Matches M5 mapper rule                                                   |
| Oversize handling                        | Omit item with `bounds_exceeded`          | No silent truncation; explicit, testable                                 |
| Empty request                            | 400 validation                            | At least one ref required                                                |

When the total budget is exhausted mid-list: include items fully until the next would exceed; omit the rest with `bounds_exceeded` (do not silently alter included item content).

Document these literals in domain constants + response `bounds` (same pattern as M5 `CONTEXT_QUERY_BOUNDS`).

---

## 5. Deferred L1 policy (must resolve for proposal; do not silently change ACL)

### Current behavior

- Sticky project-share removal excludes the item from **project discovery** (list/search/query/shared get).
- `GET /api/v1/context/:contextItemId` still succeeds for **organization members** with workspace access via `requireWorkspaceAccess` (org membership join), if the item remains `active`.
- Sticky removal is **not** equivalent to revoking workspace-local access under today’s model.

### Is org-member workspace access intentional?

**Yes for M0–M5 as implemented:** workspace ACL is org-membership-scoped, not per-workspace membership/ownership. That predates M5 and was accepted as out of scope for M5.

### Does M6 need a policy change?

**Recommendation for M6: No ACL change.**

| Decision                               | Detail                                                                                                                                 |
| -------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| M6 stance                              | **Accept** current org-member workspace ACL as the standing product policy for workspace-local inspection                              |
| Mitigation in M6                       | Scope-pure routes; `project_shared` **must** use share eligibility; never “fall back” to `getContextItem` for sticky-removed shares    |
| Explicit non-goal                      | Do not treat sticky removal as revoking workspace-local get                                                                            |
| Before stronger intelligence (post-M6) | Write an ADR choosing (A) keep org-member ACL, or (B) restrict workspace-local access to workspace owner/enrolled actor / finer grants |

### Security implications

- A caller with org membership can still read workspace-local content for sticky-removed items **if** they obtain `contextItemId` and call workspace-local APIs / assemble with `workspace_local` scope.
- Project-scoped assemble will **not** return those bodies for `project_shared` refs after sticky removal.
- Eye and future agents must prefer project assemble for project evidence so sticky opt-out is honored in that corpus.

**Do not silently tighten or loosen authorization in M6.** Any ACL change requires an explicit, reviewed security decision outside “assembly feature” framing.

---

## 6. API and contract proposal

### Why a new endpoint (minimal, justified)

Existing single-item GETs remain the source of truth for authorization. M6 still needs a **pack contract** for:

- Server-enforced bounds
- Deterministic multi-ref assembly
- Partial inclusion/omission semantics
- Versioned schema for future intelligence consumers

Client-only looping cannot enforce total budgets or a stable pack schema without trusting the client.

### Proposed endpoints (scope-pure)

| Method | Path                                               | Auth                    |
| ------ | -------------------------------------------------- | ----------------------- |
| POST   | `/api/v1/projects/:projectId/context/assemble`     | user + project access   |
| POST   | `/api/v1/workspaces/:workspaceId/context/assemble` | user + workspace access |

### Request (sketch)

```json
{
  "evidence": [
    {
      "evidenceRef": {
        "contextItemId": "…",
        "scope": "project_shared",
        "shareId": "…"
      },
      "expectedContentHash": "optional"
    }
  ]
}
```

### Response (sketch) — `schemaVersion: "context_pack.v1"`

```json
{
  "schemaVersion": "context_pack.v1",
  "included": [
    {
      "evidenceRef": { "contextItemId": "…", "scope": "project_shared", "shareId": "…" },
      "provenance": {
        "projectId": "…",
        "workspaceId": "…",
        "workspaceName": "…",
        "itemType": "document",
        "relativePath": "ops/runbook.md",
        "contentHash": "…"
      },
      "title": "ops/runbook.md",
      "contentText": "full included text",
      "contentChars": 4096
    }
  ],
  "omitted": [{ "evidenceRef": { "…": "…" }, "reason": "unavailable" }],
  "bounds": {
    "maxItems": 10,
    "maxCharsPerItem": 4096,
    "maxTotalChars": 16384
  },
  "stats": {
    "requested": 3,
    "included": 2,
    "omitted": 1,
    "totalContentChars": 5200
  }
}
```

### Omission reasons (closed enum)

`duplicate` | `unavailable` | `content_not_exposed` | `content_changed` | `bounds_exceeded` | `scope_mismatch`

### Errors

| Case                                       | HTTP                         | Notes                                  |
| ------------------------------------------ | ---------------------------- | -------------------------------------- |
| Bad body / too many refs / bad scope rules | 400                          | Zod / domain validation                |
| No access to project/workspace             | 403                          | Same style as existing routes          |
| Valid assemble with zero included          | 200                          | Empty `included`, populated `omitted`  |
| Never                                      | 5xx with SQL/internal detail | Map DomainError; redact bodies in logs |

### Versioning

- New schema id: `context_pack.v1`
- Do **not** break `context_evidence.v1`
- Assembly does not persist packs (ephemeral response), matching M5 evidence ephemerality

### Eye

Minimal: after an evidence query, “Assemble pack” using returned refs; render included titles + truncated text as **React text nodes**; show omission reasons. No HTML injection.

---

## 7. Threat model and tests

### Threats

| Threat                                     | Mitigation                                               |
| ------------------------------------------ | -------------------------------------------------------- |
| Stolen evidence/share IDs as bearer tokens | Reauth every ref; IDs only                               |
| Sticky bypass via workspace get            | Project assemble uses share path only; document L1       |
| Cross-tenant pack fishing                  | Route ACL + opaque `unavailable`                         |
| Content amplification beyond M4/M5         | Omission on bounds overflow + exposure gates             |
| Log leakage of bodies/queries              | Extend redaction keys (`contentText`, pack fields)       |
| Alternate retrieval SQL                    | Code review + tests; service only calls existing getters |
| Client hash / provenance spoofing          | Server regenerates provenance from live authorized rows  |

### Required tests (integration-first for authz/lifecycle)

1. Cross-tenant evidence refs → no content; omit or 403 at route
2. Unauthorized / wrong-project `shareId` → omit `unavailable`
3. After sticky removal → project assemble omits; shared get still 404
4. After delete / disconnect → omit; getters 404
5. Mixed accessible + inaccessible → partial pack, stable order
6. Bounds: 11th ref rejected at validation; total char gate yields `bounds_exceeded`
7. Deterministic ordering + duplicate first-wins
8. Provenance matches authorized item fields; hash mismatch → `content_changed`
9. `content_not_exposed` when permissions deny body
10. Logs/errors do not contain content bodies
11. Unit: bounds evaluation, budget accounting, reason enums
12. Regression: M4 `retrieval.ts` untouched; M5 query behavior unchanged

---

## 8. Milestone boundaries

### In scope

- Contracts + domain constants for `context_pack.v1`
- Assembly service wrapping existing getters
- Project + workspace assemble routes
- Integration + unit tests listed above
- Minimal Eye assemble UX
- This plan + completion/security notes when implemented
- Explicit L1 documentation (accept current ACL; no silent change)

### Out of scope

- LLMs / model calls / embeddings / agents / autonomous execution
- Vector or graph databases
- New retrieval algorithms or changes to M4 ranking
- New dependencies unless a concrete, reviewed necessity appears (expect **none**)
- Migrations / schema changes (expect **none**)
- Unrelated refactors
- Changing sticky-share or org-member ACL behavior
- Merging to `main` / opening PRs / pushing (unless separately requested)
- Persisting assembled packs

---

## 9. Risks and open questions

| ID  | Topic                                                   | Notes                                                 | Needs decision before impl?    |
| --- | ------------------------------------------------------- | ----------------------------------------------------- | ------------------------------ |
| R1  | L1 ACL                                                  | Accepted for M6; ADR before intelligence features     | Product ack of “accept”        |
| R2  | Bound values                                            | 10 / 4096 / 16384 are proposals                       | Confirm or adjust numbers      |
| R3  | Hash mismatch behavior                                  | Omit vs include with warning                          | Prefer omit `content_changed`  |
| R4  | Whether to echo M5 scores in pack                       | Non-authoritative if present                          | Default: omit in M6            |
| R5  | Remote `main` absent                                    | Feature branch is default on GitHub                   | Ops: PR/merge separate from M6 |
| R6  | Full content in Eye                                     | XSS-safe text rendering required                      | Follow M5 pattern              |
| R7  | Workspace assemble of items sticky-removed from project | Allowed under accepted L1 if scope is workspace_local | Document in API docs           |

---

## 10. Implementation task sequence (after approval)

1. Freeze baseline at M5 `371da52`; create `feat/m6-context-assembly` (when approved).
2. Add domain constants + pure truncation/budget helpers + unit tests.
3. Add `context_pack.v1` Zod contracts; export from `@hive/contracts`.
4. Implement `assembleProjectContextPack` / `assembleWorkspaceContextPack` calling existing getters only.
5. Register routes; wire auth plugins; map DomainError consistently.
6. Extend observability redaction for assemble body fields.
7. Add hive-api integration tests (authz, lifecycle, bounds, partial).
8. Minimal Eye: assemble from last evidence query; text-safe render.
9. Write completion + security review notes; run full verification suite.
10. Stop for review — commit/push only when requested.

---

## 11. Verification plan

```bash
set -a && source .env && set +a
pnpm db:migrate
HIVE_INTEGRATION=1 pnpm --filter @hive/hive-api test
pnpm build
pnpm typecheck
pnpm test
pnpm lint
pnpm format:check
git diff 371da52 -- apps/hive-api/src/services/retrieval.ts   # must be empty
```

---

## 12. Files expected to change (implementation phase)

| Path                                                     | Change                                        |
| -------------------------------------------------------- | --------------------------------------------- |
| `packages/contracts/src/context-pack.ts`                 | **New** — request/response schemas            |
| `packages/contracts/src/index.ts`                        | Export                                        |
| `packages/domain/src/context-pack.ts`                    | **New** — bounds and budget helpers           |
| `packages/domain/src/context-pack.test.ts`               | **New**                                       |
| `packages/domain/src/index.ts`                           | Export                                        |
| `apps/hive-api/src/services/context-assemble.ts`         | **New** — orchestration over existing getters |
| `apps/hive-api/src/routes/context-assemble.ts`           | **New**                                       |
| `apps/hive-api/src/app.ts`                               | Register routes                               |
| `apps/hive-api/src/context-assemble.integration.test.ts` | **New**                                       |
| `packages/observability/src/logger.ts`                   | Redaction keys if needed                      |
| `apps/eye-web/src/lib/api-client.ts`                     | Assemble client                               |
| `apps/eye-web/src/components/identity-console.tsx`       | Minimal UI                                    |
| `docs/development/milestone-6-completion-report.md`      | Later                                         |
| `docs/development/milestone-6-security-audit.md`         | Later                                         |

**Expected unchanged:** `apps/hive-api/src/services/retrieval.ts`, migrations, dependency manifests (unless justified exception), M1–M3 share semantics, M5 evidence schema.

---

## Approval gate

Do **not** implement until this proposal is reviewed, especially:

1. Confirm assemble endpoints vs client-only composition
2. Confirm bounds (10 / 4096 / 16384)
3. Explicitly accept L1 “no ACL change in M6”
4. Confirm scope-pure routes (no mixed project+workspace packs)
   )
