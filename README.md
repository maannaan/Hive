# Hive

Hive is an open-core platform for authorized, shared project context. Eye is the human client. People can work in separate workspaces while Hive keeps what may be shared, what was removed, and where a fact came from.

`main` is the stable line. Features are developed on branches and merge only after tests and review.

This release can connect a workspace, share context into a project, query evidence, assemble a bounded pack, and answer a question from that pack alone. It does not run agents, plan unattended work, or execute changes.

## What works today

- Register a user, organization, project, and workspace.
- Enroll a local connector, preview a sync, approve it, and revoke or disconnect it.
- Share workspace context into a project, and remove a share without auto-restoring it.
- Search eligible context, return typed evidence, and assemble a bounded pack.
- Ask a question. The answer uses only the pack assembly already authorized. With no model configured, Hive returns matching excerpts and says so.

## What this release does not do

- Autonomous agents or unattended execution
- A planner or capability marketplace
- A graph database, embeddings, or a second retrieval path
- Team invitations beyond organization membership

The product direction is in [docs/product/hive-eye-detailed-development-blueprint.html](docs/product/hive-eye-detailed-development-blueprint.html). Security boundaries for this release are in [docs/security/launch-notes.md](docs/security/launch-notes.md).

## Stack

- TypeScript (strict), Node.js 24, pnpm workspaces, Turborepo
- Fastify + Zod + OpenAPI
- PostgreSQL + Drizzle ORM/migrations
- Temporal (durable workflows)
- Next.js + React + Tailwind (Eye)

## Repository layout

```text
apps/
  hive-api/       HTTP API (no secrets exposed to Eye)
  hive-worker/    Temporal worker process
  eye-web/        Eye UI (API + contracts only)
  hive-connector/ Local workspace connector
packages/
  domain/         Core types and invariants
  contracts/      Shared Zod API schemas
  database/       Drizzle schema, client, migrations
  config/         Validated environment configuration
  observability/  Logging and correlation IDs
infrastructure/docker/   PostgreSQL + Temporal Compose
docs/                    Architecture, product blueprint, setup
```

## License

Apache License 2.0. See [LICENSE](LICENSE).

## Prerequisites

- Node.js 24 (`nvm use` reads `.nvmrc`)
- pnpm 9
- Docker Desktop / Docker Compose

## Quick start

```bash
cp .env.example .env
pnpm install
pnpm infra:up
pnpm db:migrate
pnpm --filter @hive/hive-api start
pnpm --filter @hive/hive-worker start
pnpm --filter @hive/eye-web dev
```

- API: http://localhost:3010 (`/health`, `/ready`, `/docs`)
- Eye: http://localhost:3000
- Temporal UI: http://localhost:8080

Optional cited-answer model settings are documented in `.env.example`. Leave them unset to use excerpt answers.

## Scripts

| Script                         | Purpose                               |
| ------------------------------ | ------------------------------------- |
| `pnpm dev`                     | Run package/app `dev` tasks via Turbo |
| `pnpm build`                   | Production builds                     |
| `pnpm test`                    | Unit tests                            |
| `pnpm typecheck`               | Strict TypeScript checks              |
| `pnpm lint`                    | ESLint                                |
| `pnpm format`                  | Prettier write                        |
| `pnpm infra:up` / `infra:down` | Local Postgres + Temporal             |
| `pnpm db:migrate`              | Apply Drizzle migrations              |
| `pnpm db:generate`             | Generate migrations from schema       |

Integration tests (Postgres required):

```bash
set -a && source .env && set +a
HIVE_INTEGRATION=1 pnpm --filter @hive/hive-api test
```

## Security notes

- Eye never receives database credentials and must not import `@hive/database`.
- Secrets stay in environment variables (see `.env.example`).
- Evidence and share ids are references. Every read is authorized again.
- Authorization stays outside any model. A model, when configured, sees only the already assembled pack.
- See [docs/security/launch-notes.md](docs/security/launch-notes.md).

## Documentation

- [Local setup](docs/development/local-setup.md)
- [Launch security notes](docs/security/launch-notes.md)
- [System overview](docs/architecture/system-overview.md)
- [Repository structure](docs/architecture/repository-structure.md)
- [ADR-0001 Monorepo](docs/decisions/ADR-0001-monorepo-architecture.md)
- [ADR-0002 Temporal](docs/decisions/ADR-0002-durable-workflow-engine.md)
