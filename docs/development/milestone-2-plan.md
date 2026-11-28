# Milestone 2 Plan — Workspace Connector & Verified Context Capture

## Verified base

- Git root: `/Users/apple/Desktop/Manan/Hive`
- HEAD: `84d912ed0df4d38aad1a7ae5829d784553e44f86`
- Blueprint: leave untouched

## Objective

Read-only local connector that enrolls with existing Hive workspace credentials, captures a small permissioned context set with explicit approval, and syncs idempotently into Hive. Preserve Milestone 0/1 behavior.

## Missing API (why required)

M1 has enrollment, hashed credentials, heartbeat, revocation, and permission flags, but no context storage or sync/list/delete APIs. Heartbeat cannot store inventory or docs. New context endpoints are required.

## Architecture

- App: `apps/hive-connector` (`@hive/hive-connector`)
- Contracts: extend `packages/contracts`
- Domain helpers: `packages/domain`
- Schema/migrations: `packages/database`
- API routes/services: `apps/hive-api`
- Eye inspection UI: extend Eye console
- Auth reuse: `POST /api/v1/workspaces/enroll` + workspace Bearer

## Permission mapping (existing flags; server-enforced)

| Capture class                     | Required                                |
| --------------------------------- | --------------------------------------- |
| Any inbound sync                  | `allowInboundSync` + workspace `active` |
| Metadata / inventory / git status | also `shareContext`                     |
| Document/config bodies            | also `shareFiles`                       |
| Commands                          | unused (`shareCommands` stays false)    |

Connector cannot widen permissions.

---

## Security review adjustments (mandatory)

### 1. Safe deletion and sync reconciliation

- Connector must **not** implicitly delete context because an item is missing from a scan.
- Sync payload includes an explicit `deletionManifest` (relative paths / item keys) tied to the **specific approved sync run**.
- Partial scan, interrupted sync, or network failure must never mark “all missing” items deleted.
- Server only applies deletions when:
  - approval matches the preview/manifest hash,
  - sync run reports `scanComplete: true`,
  - deletion list is subset of previously previewed/known keys,
  - validation succeeds.
- Deletion operations are idempotent (re-deleting already-deleted is success/no-op).

### 2. Approval bound to exact preview

Approval records bind to:

- Workspace ID
- Item paths and types
- Content hashes
- Permission scope snapshot
- Preview/manifest hash (canonical hash of the approved item set)

Rules:

- Short-lived, single-use approval
- Sync must present the same manifest hash + item hashes
- If manifest, content hashes, or effective permissions change after approval → reject; require new preview + approval

### 3. Secure credential-store abstraction

- Interface: `CredentialStore` with `get` / `set` / `delete`
- Prefer OS secure store when available and healthy
- `keytar` is **not** a hard dependency; optional adapter behind the abstraction after compatibility check
- Testable fallback for development/CI: encrypted file under `~/.hive/connector/` using a key derived via OS keychain when possible; if only file fallback is available, document threat model clearly:
  - **File fallback threat model:** protects against casual disclosure in logs/screenshots and accidental commits of plaintext tokens; does **not** protect against an attacker with filesystem access to the same user profile who can also read the key material. CI uses ephemeral temp dirs. Never claim parity with OS keychain.
- Never store an encryption key unprotected beside ciphertext claiming “secure storage”
- Never log or print credentials

### 4. Stronger secret exclusion

- Keep filename denylist + `.gitignore`
- Add conservative content-based secret detection for documents and allowlisted configs (high-confidence patterns: AWS keys, private key PEM headers, `API_KEY=` assignments, etc.)
- Strict per-file and total-batch size limits
- Fail closed: scan error or uncertain → exclude file (do not upload)
- Never upload `.env`, private keys, credentials, or detected secrets
- Preview lists excluded paths/reasons **without** revealing secret contents

### 5. Explicit deletion and revocation semantics

| Operation                   | Effect                                                                                                                                                      |
| --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Remove one context item     | Soft-delete that item (`status=deleted`); idempotent                                                                                                        |
| Clear all workspace context | Soft-delete all active items for workspace; does not revoke credential                                                                                      |
| Disconnect connector        | Client calls disconnect: revoke **this** credential locally+server, stop sync; context items marked `revoked` or left `deleted` but **not** shown as active |
| Revoke workspace (Eye/user) | Immediately revoke all credentials; block heartbeat/sync; mark context non-active (`revoked`)                                                               |

Revocation immediately prevents future synchronization. Retained rows are never presented as active context in list APIs/UI.

### 6. Strictly read-only Git integration

- Fixed allowlisted Git invocations only (e.g. `rev-parse --abbrev-ref HEAD`, `status --porcelain=v1 -uall` with fixed flags)
- No user-provided Git args or shell interpolation
- Disable hooks: set `GIT_TERMINAL_PROMPT=0` and use `-c core.hooksPath=/dev/null` (or equivalent empty hooks path) so hooks cannot execute
- Constrain to selected workspace root (`cwd` = root; reject if `.git` resolves outside root)
- If unsafe/unavailable → skip git capture and report reason; **no** fallback shell

---

## Schema

1. `workspace_context_items` — provenance, hashes, types, optional capped `content_text`, status `active|deleted|revoked`
2. `workspace_sync_runs` — preview/approval/sync lifecycle; `manifest_hash`; `approval_token_hash`; `scan_complete`; item counts
3. Extend `workspaces`: `local_root_name` (basename only), `last_sync_at`, `connector_version`

Unique idempotency key: `(workspace_id, item_type, coalesce(relative_path,''))`.

## API routes

**Workspace credential:** preview, create approval, sync (with bound approval + optional deletion manifest), disconnect  
**User bearer:** list by project/workspace, item detail, sync-status, delete item, clear workspace context

Derive org/project from DB; never trust client-supplied ownership IDs.

## Connector CLI

`enroll`, `connect --root`, `preview`, `sync`, `status`, `disconnect`  
Read-only scan; explicit approval; retries without destructive reconciliation.

## Eye UI

Show sync status, counts, items/provenance, remove item, clear context, disconnect/revoke; never show credentials; inactive/revoked items not shown as active.

## Tests (include each security adjustment)

1. Deletion only via explicit manifest after complete scan; partial failure does not mass-delete
2. Approval rejects changed hashes/manifest/permissions
3. Credential store abstraction + fallback threat-model docs; no credential logging
4. Content secret detection excludes matches; uncertain excludes; size limits
5. Remove vs clear vs disconnect vs revoke semantics
6. Git allowlist + hooks disabled; skip-with-reason path; no shell fallback

Also: path traversal, symlink escape, gitignore, authz cross-tenant, revoked sync rejection, M0/M1 regression.

## Conflicts / resolutions

| Potential conflict                          | Resolution                                                               |
| ------------------------------------------- | ------------------------------------------------------------------------ |
| Earlier “mark missing as deleted” sync idea | Replaced by explicit deletion manifest + `scanComplete`                  |
| Hard `keytar` dependency                    | Abstraction + optional OS store + documented fallback                    |
| Git via unconstrained library defaults      | Wrap with fixed args + hooks disabled + skip-on-failure                  |
| Soft-delete vs hard-delete after revoke     | Retain rows; status `revoked`/`deleted`; list APIs filter to active only |

## Verification

Build, typecheck, lint, format, full tests, migrations, integration tests. Blueprint unchanged. **No commit/push.** Completion report at `docs/development/milestone-2-completion-report.md`.

## Out of scope

Graph, LLM summarization, embeddings, full ingestion, agents, write/modify workspace, arbitrary shell, MCP/A2A, voice/computer-use, K8s.
