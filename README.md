# Hive

Hive is the core intelligence and orchestration platform. **Eye** is the first user-facing application built on top of Hive.

Milestone 0 established the monorepo foundation. Milestone 1 adds identity, organization/project ownership, workspace enrollment, credentials, and audit events.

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
packages/
  domain/         Core types and invariants
  contracts/      Shared Zod API schemas
  database/       Drizzle schema, client, migrations
  config/         Validated environment configuration
  observability/  Logging and correlation IDs
infrastructure/docker/   PostgreSQL + Temporal Compose
docs/                    Architecture, ADRs, local setup
```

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

Integration workflow test (infra + worker required):

```bash
HIVE_INTEGRATION=1 pnpm --filter @hive/hive-api test
```

## Security notes

- Eye never receives database credentials and must not import `@hive/database`
- Secrets stay in environment variables (see `.env.example`)
- Authorization remains outside the LLM; Milestone 0 only establishes extension points

## Documentation

- [Local setup](docs/development/local-setup.md)
- [System overview](docs/architecture/system-overview.md)
- [Repository structure](docs/architecture/repository-structure.md)
- [ADR-0001 Monorepo](docs/decisions/ADR-0001-monorepo-architecture.md)
- [ADR-0002 Temporal](docs/decisions/ADR-0002-durable-workflow-engine.md)
