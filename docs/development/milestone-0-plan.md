# Milestone 0 Plan — Production-minded Monorepo Foundation

## Current repository state

- Path: `/Users/apple/Desktop/Manan/Hive`
- Greenfield: only the product blueprint HTML existed
- Git previously resolved to `/Users/apple` (home). Hive now has its own `.git` root at `/Users/apple/Desktop/Manan/Hive`
- Blueprint preserved at `docs/product/hive-eye-detailed-development-blueprint.html` (contents unmodified)
- Local environment: Node.js 24 (nvm), pnpm 9.15.0, Docker Compose available

## Planned changes

1. pnpm + Turborepo monorepo with strict TypeScript
2. Packages: `domain`, `contracts`, `database`, `config`, `observability`
3. Apps: `hive-api` (Fastify), `hive-worker` (Temporal), `eye-web` (Next.js)
4. PostgreSQL + Drizzle migrations for org/user/project/workspace/task/task_events
5. Temporal demo workflow (deterministic, no AI planning)
6. Docker Compose for Postgres + Temporal
7. Vitest tests, docs, ADRs, completion report

## Dependencies

- Node.js 24, pnpm 9
- Fastify, Zod, Drizzle, Temporal SDK, Next.js, React, Tailwind, Vitest
- Docker: PostgreSQL, Temporal auto-setup

## Implementation order

1. Workspace foundation + `.nvmrc` / engines
2. Shared packages (innermost first)
3. hive-api
4. hive-worker
5. eye-web (API-only; no database access)
6. Docker Compose
7. Tests and verification
8. Documentation and completion report

## Risks

- Accidental use of home-directory git — mitigate by always verifying `git rev-parse --show-toplevel`
- Temporal/Postgres readiness on first boot — document retries and health checks
- Node PATH shadowing by other runtimes — always `nvm use` from `.nvmrc`

## Verification strategy

- `pnpm install`, `format`, `lint`, `typecheck`, `test`, `build`
- Compose up; run migrations
- Start API + worker; start demo workflow and retrieve result
- Confirm Eye fetches Hive API health via contracts
- Review git diff; confirm no files outside Hive were modified
