# Repository structure

## Apps

| App                   | Responsibility                                              |
| --------------------- | ----------------------------------------------------------- |
| `apps/hive-api`       | Fastify HTTP API, OpenAPI, readiness, workflow start/status |
| `apps/hive-worker`    | Temporal worker bootstrap and demo workflow registration    |
| `apps/hive-connector` | Read-only local connector for enrolled workspace context    |
| `apps/eye-web`        | Next.js Eye shell; API connectivity only                    |

## Packages

| Package                  | Responsibility                                      |
| ------------------------ | --------------------------------------------------- |
| `packages/domain`        | Types, domain errors, task transition invariants    |
| `packages/contracts`     | Zod request/response schemas shared by Hive and Eye |
| `packages/database`      | Drizzle schema, client, migrations, DB health       |
| `packages/config`        | Zod-validated env for API, worker, Eye              |
| `packages/observability` | Structured logging, request/correlation IDs         |

## Infrastructure and docs

- `infrastructure/docker` — Compose for Postgres, Temporal, Temporal UI
- `docs/architecture` — system design
- `docs/decisions` — ADRs
- `docs/development` — local setup and milestone reports
- `docs/product` — preserved product blueprint (unmodified HTML)

## Intentionally omitted

No Redis, Kafka, graph DB, vector DB, Kubernetes, planner package, or empty speculative packages in Milestone 0.
