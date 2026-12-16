# Milestone 6 completion report — Deterministic Context Assembly

## Baseline

- Branch: `feat/m6-context-assembly`
- Base: M5 `371da52`
- M4 `retrieval.ts`: unchanged vs `371da52`

## Architecture

```
Eye → POST …/context/assemble → Context Assemble Service
  → require project/workspace access
  → per evidenceRef (request order, first-wins dedupe):
       project_shared  → getSharedProjectContext (share eligibility / sticky)
       workspace_local → getContextItem (org-member workspace ACL)
  → hash check (optional expectedContentHash)
  → exposure + pack budgets (no silent truncation)
  → context_pack.v1
```

No alternate retrieval SQL. Evidence IDs are not capability tokens.

## API

| Method | Path                                               | Auth                                                         |
| ------ | -------------------------------------------------- | ------------------------------------------------------------ |
| POST   | `/api/v1/projects/:projectId/context/assemble`     | user + project access; `project_shared` + `shareId` required |
| POST   | `/api/v1/workspaces/:workspaceId/context/assemble` | user + workspace access; `workspace_local` only              |

**Bounds:** max 10 refs; max 4096 chars/item; max 16384 total chars; counting = JS string length (UTF-16 code units). Oversize → omit `bounds_exceeded` (no truncation).

**Omissions:** `duplicate` | `unavailable` | `content_not_exposed` | `content_changed` | `bounds_exceeded` | `scope_mismatch`

## L1

Preserved. Sticky removal blocks **project** assemble via share path. Workspace assemble may still include active local items for org members.

## Character counting

Documented in `CONTEXT_PACK_BOUNDS.charCounting = js_string_length_utf16` and domain helpers.

## Files

**New:** contracts/context-pack, domain/context-pack (+tests), services/context-assemble, routes/context-assemble, context-assemble.integration.test, M6 docs
**Touched:** app.ts, contracts/domain index, observability redaction, Eye api-client + assemble UI
**Unchanged:** `services/retrieval.ts`, migrations, dependencies
