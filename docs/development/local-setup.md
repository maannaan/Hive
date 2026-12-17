# Local setup

## 1. Node.js 24

```bash
cd /Users/apple/Desktop/Manan/Hive
nvm install
nvm use   # reads .nvmrc -> 24
node -v   # expect v24.x
```

## 2. Install

```bash
cp .env.example .env
pnpm install
```

## 3. Infrastructure

```bash
pnpm infra:up
pnpm db:migrate
```

Services:

- PostgreSQL `localhost:5432` (user/password/db: `hive`)
- Temporal `localhost:7233`
- Temporal UI `localhost:8080`

## 4. Run applications

```bash
pnpm --filter @hive/hive-api start
pnpm --filter @hive/hive-worker start
pnpm --filter @hive/eye-web dev
```

Default API port is **3010** to avoid common local conflicts on 3001.

### Workspace connector (Milestone 2)

```bash
pnpm --filter @hive/hive-connector build
pnpm --filter @hive/hive-connector start -- enroll <enrollmentCode>
pnpm --filter @hive/hive-connector start -- connect --root /path/to/workspace
pnpm --filter @hive/hive-connector start -- preview
pnpm --filter @hive/hive-connector start -- sync --approve
pnpm --filter @hive/hive-connector start -- disconnect
```

Credentials are stored under `~/.hive/connector/` via the encrypted file CredentialStore fallback (see connector threat model in source). Never print credentials. Enable `allowInboundSync` / `shareContext` / `shareFiles` on the workspace before syncing document bodies.

## 5. Smoke checks

```bash
curl http://localhost:3010/health
curl http://localhost:3010/ready
curl -X POST http://localhost:3010/api/v1/workflows/demo \
  -H 'content-type: application/json' \
  -d '{"taskName":"demo"}'
```

Open Eye at http://localhost:3000 and confirm connection status.

## 6. Milestone 1 identity smoke checks

```bash
# Register
curl -s -X POST http://localhost:3010/api/v1/auth/register \
  -H 'content-type: application/json' \
  -d '{"email":"you@example.com","displayName":"You","password":"password-12345"}'

# Use returned token as: Authorization: Bearer <token>
# Create org → project → workspace via Eye UI or API docs at /docs
```

After registering a workspace in Eye, copy the one-time enrollment code immediately (it is not shown again), then:

```bash
curl -s -X POST http://localhost:3010/api/v1/workspaces/enroll \
  -H 'content-type: application/json' \
  -d '{"enrollmentCode":"enr_..."}'
```

Apply migrations after pulling schema changes:

```bash
pnpm db:migrate
```

## Troubleshooting

| Symptom                      | Likely cause                 | Fix                                               |
| ---------------------------- | ---------------------------- | ------------------------------------------------- |
| `/ready` postgres down       | Compose not healthy          | `pnpm infra:up`, wait, remigrate                  |
| Temporal connection refused  | Temporal still booting       | Retry for ~30s after `infra:up`                   |
| Port already allocated       | Another local service        | Change `HIVE_API_PORT` / Eye URL in `.env`        |
| Worker cannot find workflows | Running wrong entry          | Use `start` after `pnpm build`, or `dev` with tsx |
| Eye shows unreachable        | API not running or wrong URL | Set `NEXT_PUBLIC_HIVE_API_URL`                    |

## Recovery

### Postgres down

```bash
pnpm infra:logs
pnpm infra:up
curl http://localhost:3010/ready
pnpm db:migrate
```

### Temporal down

Check `hive-temporal` and `hive-temporal-postgres` in `docker ps`. Restart with `pnpm infra:up`, wait ~30s for `temporalio/auto-setup` to finish initializing, and confirm Temporal UI responds at http://localhost:8080.

### Connector offline

Verify the workspace status and permissions in Eye (`shareContext`, `shareFiles`, `allowInboundSync`, `shareToProject`). Credentials live under `~/.hive/connector/`; if the workspace was revoked, register a new enrollment code and re-run `enroll`, `connect`, `preview`, and `sync --approve`.

### Re-running migrations

```bash
pnpm db:migrate
```

Drizzle tracks applied migrations in Postgres, so re-running `pnpm db:migrate` is safe and applies only pending migrations.

### Rate-limit and proxy notes (beta)

- Rate-limit counters in `hive-api` are stored in-process (capped at 10,000 active buckets per instance). In multi-process or multi-replica deployments, effective limits scale with replica count.
- `trustProxy` is disabled by default so clients cannot spoof `X-Forwarded-For`. If running `hive-api` behind a reverse proxy, set `HIVE_TRUST_PROXY_CIDRS` to an explicit comma-separated allowlist of proxy IPs/CIDRs.

## Git safety

Operate git only inside this repository:

```bash
git rev-parse --show-toplevel
# must print .../Desktop/Manan/Hive
```

Do not run git commands against the home directory.
