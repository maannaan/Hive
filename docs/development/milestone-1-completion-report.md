# Milestone 1 completion report

## 1. Architecture and schema changes

Built on Milestone 0 (`2145d6fa…`) without changing the product blueprint.

**New / extended tables** (migration `packages/database/drizzle/0001_overjoyed_viper.sql`):

- `users.password_hash` — scrypt password verifier
- `organization_memberships` — user↔org role (`owner`|`admin`|`member`)
- `user_api_tokens` — hashed bearer tokens (revocable, optional expiry)
- `workspaces` extended — `status`, `permissions` (restrictive defaults), `last_seen_at`
- `workspace_enrollment_codes` — hashed one-time codes with expiry/`used_at`
- `workspace_credentials` — hashed workspace credentials with `revoked_at`
- `audit_events` — append-only security-sensitive actions

**Service layers** in `apps/hive-api/src/services/` enforce membership before any org/project/workspace mutation or read.

## 2. API routes and contracts

Contracts: `packages/contracts/src/auth.ts`, `identity.ts`

| Method   | Path                                               | Auth                     |
| -------- | -------------------------------------------------- | ------------------------ |
| POST     | `/api/v1/auth/register`                            | public                   |
| POST     | `/api/v1/auth/login`                               | public                   |
| GET      | `/api/v1/me`                                       | user bearer              |
| POST/GET | `/api/v1/organizations`                            | user bearer              |
| POST/GET | `/api/v1/organizations/:organizationId/projects`   | user bearer + membership |
| POST/GET | `/api/v1/projects/:projectId/workspaces`           | user bearer + membership |
| GET      | `/api/v1/workspaces/:workspaceId`                  | user bearer + membership |
| POST     | `/api/v1/workspaces/:workspaceId/enrollment-codes` | user bearer + write role |
| POST     | `/api/v1/workspaces/enroll`                        | enrollment code          |
| PATCH    | `/api/v1/workspaces/:workspaceId/permissions`      | user bearer + write role |
| POST     | `/api/v1/workspaces/:workspaceId/disable`          | user bearer + write role |
| POST     | `/api/v1/workspaces/:workspaceId/revoke`           | user bearer + write role |
| POST     | `/api/v1/workspaces/:workspaceId/heartbeat`        | workspace credential     |

`UNAUTHORIZED` → 401, `FORBIDDEN` → 403.

## 3. Eye UI functionality

`IdentityConsole` on the Eye home page:

- Register / login (token stored in browser localStorage only)
- Create/select organizations and projects
- Register workspaces; show enrollment code **once**
- List status + last-seen
- Toggle explicit permissions (default all false)
- Disable / revoke with confirmation

Eye still uses `@hive/contracts` + Hive HTTP only (no database access).

## 4. Security controls

- Ownership via `organization_memberships` checked server-side
- Client-supplied org/project/workspace IDs never trusted without membership
- Enrollment codes + user/workspace credentials stored as SHA-256 hashes only
- Enrollment codes single-use and expiry-enforced
- Revocation invalidates workspace credentials
- Logger redacts tokens, enrollment codes, credentials, password fields
- Audit events for register/login, org/project/workspace create, enrollment, permission changes, disable/revoke
- No shell execution, filesystem ingestion, or autonomous agents

## 5. Tests and verification results

Commands run:

- `pnpm build` — pass
- `pnpm typecheck` — pass
- `pnpm test` — pass
- `pnpm lint` — pass
- `pnpm format` / `format:check` — pass
- `pnpm db:migrate` — pass (`0001_overjoyed_viper.sql`)
- `HIVE_INTEGRATION=1 pnpm --filter @hive/hive-api test` — pass (8 tests), including:
  - cross-org project denial (403)
  - cross-user workspace denial (403)
  - enrollment once / reuse (409) / expired (401)
  - revoked credential heartbeat (401)
  - cross-workspace credential mismatch (403)
  - restrictive permission defaults
  - audit event presence
  - existing Temporal demo workflow still green
- `HIVE_INTEGRATION=1` database health test — pass

Blueprint hash unchanged: `8029810ead32f63c91e3975d27164c5dae8485b3fa695451e641ab1ec4752c1c`

## 6. Migration and local setup

```bash
cd /Users/apple/Desktop/Manan/Hive
nvm use
cp .env.example .env   # if needed
pnpm install
pnpm infra:up
pnpm db:migrate
pnpm --filter @hive/hive-api start
pnpm --filter @hive/eye-web dev
```

Open http://localhost:3000 — register a user, create org/project/workspace, copy enrollment code, enroll via API:

```bash
curl -s -X POST http://localhost:3010/api/v1/workspaces/enroll \
  -H 'content-type: application/json' \
  -d '{"enrollmentCode":"enr_..."}'
```

## 7. Known limitations and next milestone

**Limitations**

- Identity is Hive-local email/password + opaque bearer tokens (not SSO/OIDC)
- No invite/join flow for additional org members beyond creator-as-owner
- Workspace enrollment is manual (no connector agent yet)
- Eye stores session token in localStorage (fine for local milestone, not production browser hardening)
- No refresh-token rotation / MFA

**Recommended Milestone 2**

- Org member invites + role management
- First local connector using workspace credentials + heartbeats
- Scoped event ingestion with provenance (still no broad autonomy)
