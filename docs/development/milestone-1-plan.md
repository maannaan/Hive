# Milestone 1 Plan — Identity, Organizations, Projects & Workspace Registration

## Base

- Repo: `/Users/apple/Desktop/Manan/Hive`
- HEAD: `2145d6fa18b780efcdfbd45880effb2e1f257d1c`
- Blueprint: untouched

## Existing gaps

Milestone 0 has org/user/project/workspace tables but no membership, auth, enrollment, credentials, or audit. Eye only shows API health. API has no authorization.

## Schema changes

- `organization_memberships` — user↔org with role (`owner`|`admin`|`member`)
- `user_api_tokens` — hashed bearer tokens for human users (revocable)
- Extend `workspaces` — `status`, `permissions` (jsonb, restrictive defaults), `last_seen_at`
- `workspace_enrollment_codes` — hashed one-time codes with expiry + `used_at`
- `workspace_credentials` — hashed workspace credentials, revocable
- `audit_events` — append-only security-sensitive actions

## Auth model

- Dev-friendly identity (no SSO): `POST /api/v1/auth/register` and `POST /api/v1/auth/login` issue opaque bearer tokens (shown once; only hash stored).
- Fastify auth plugins: user bearer for management APIs; workspace credential bearer for heartbeat.
- Ownership checks at service layer; never trust client-supplied IDs alone.
- Map `UNAUTHORIZED` → 401, `FORBIDDEN` → 403.

## API routes

- Auth: register, login, me
- Orgs: create, list
- Projects: create/list under org
- Workspaces: register, list, get, permissions patch, disable, revoke, enrollment regenerate
- Enrollment: `POST /workspaces/enroll` (one-time code → credential once)
- Heartbeat: `POST /workspaces/:id/heartbeat`

## Eye UI

- Register/login
- Org + project selection/creation
- Workspace list, register, enrollment code display (once), status/last-seen, permissions, revoke

## Tests

- Unit: hashing, permission defaults, enrollment expiry/reuse rules
- Integration: CRUD happy path, cross-tenant denial, enrollment once/expired/reuse, revoke, audit writes

## Out of scope

Graph, ingestion, agents, MCP/A2A, voice, billing/SSO, K8s.
