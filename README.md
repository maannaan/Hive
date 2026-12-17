# Hive

**Authorized shared project context, with an answer that can name its source.**

[Contributing](CONTRIBUTING.md) · [Security](docs/security/launch-notes.md) · [Architecture](docs/architecture/system-overview.md) · [Issues](https://github.com/maannaan/Hive/issues) · [License](LICENSE)

[![CI](https://github.com/maannaan/Hive/actions/workflows/ci.yml/badge.svg)](https://github.com/maannaan/Hive/actions/workflows/ci.yml)
[![License](https://img.shields.io/badge/license-Apache%202.0-blue)](LICENSE)
[![Node](https://img.shields.io/badge/node-%3E%3D24-339933?logo=node.js&logoColor=white)](https://nodejs.org)
[![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org)
[![Release](https://img.shields.io/github/v/release/maannaan/Hive?label=release)](https://github.com/maannaan/Hive/releases/latest)
[![PRs welcome](https://img.shields.io/badge/PRs-welcome-38d591)](CONTRIBUTING.md)

Hive keeps project context permissioned. People work in their own workspaces. A connector publishes files only after a preview and an approval. A project sees an item only while that workspace has shared it. Eye, the human client, asks Hive for evidence, a bounded pack, and a cited answer. It never opens the database.

`v0.1.0` is the first stable release: provenance and a pack-bounded answer, before unattended execution. The planner, one approved draft, project invitations, and Postgres dependency edges are in this tree.

## Why

Shared project knowledge usually lives in a chat transcript or a folder someone copied. Neither of those can tell you who may still see a file after it was removed from the project, or which sentence an answer came from.

Hive stores that boundary in the product:

- Workspace context stays with the organization that captured it.
- Project sharing is explicit, and a sticky removal stays removed.
- Search returns typed evidence. Assembly builds a bounded pack. The answer may use only that pack.

## Features

### Identity and enrollment

Register a user, an organization, a project, and a workspace. A workspace enrolls a local connector with a one-time code.

### Connector capture

The connector previews a sync, waits for approval, then publishes. You can revoke the credential or disconnect the workspace. Document bodies are shared only when the workspace allows it.

### Project shares

A workspace can opt context into a project. Removing a share hides that item from project discovery, project assembly, and project answers. It does not silently return on the next sync.

### Evidence and packs

Lexical search returns eligible context as evidence. Assembly turns up to ten of those references into a pack, with a fixed character budget and no silent truncation. Every read checks membership again. An evidence id is not a capability.

### Cited answers

Ask a question about the current evidence list. Hive assembles the pack, then answers from the included items only.

- A supported claim names an included item, and its text appears in that item.
- A claim that names anything else is dropped.
- An empty pack returns uncertainty.
- With no model configured, Hive returns matching excerpts and marks the result `no_model_configured`.

### Plans, one draft, and the team

A plan is stored for review. Nothing in the planner runs. One capability, `draft_summary`, can write a draft after a single-use approval that expires. Project invitations, activity, and handoff stay inside that project. Dependency edges are exact path mentions in Postgres, checked again against the caller's current shares.

## How it works

```mermaid
flowchart LR
  connector[Local connector] --> items[Workspace context]
  items --> shares[Project shares]
  shares --> query[Evidence query]
  query --> assemble[Context pack]
  assemble --> answer[Cited answer]
  answer --> eye[Eye]
```

| Piece                | Where                                   | Role                                                                |
| -------------------- | --------------------------------------- | ------------------------------------------------------------------- |
| Eye                  | `apps/eye-web`                          | Next.js client. Calls the Hive API only.                            |
| API                  | `apps/hive-api`                         | Identity, shares, retrieval, assembly, and answers.                 |
| Connector            | `apps/hive-connector`                   | Local, read-only capture after enrollment.                          |
| Worker               | `apps/hive-worker`                      | Temporal worker for durable tasks.                                  |
| Domain and contracts | `packages/domain`, `packages/contracts` | Invariants and the Zod API shared by Hive and Eye.                  |
| Database             | `packages/database`                     | PostgreSQL schema and migrations. Eye does not import this package. |

## Status

| Capability                                      | Status  |
| ----------------------------------------------- | ------- |
| Users, organizations, projects, workspaces      | Shipped |
| Connector preview, approval, revoke, disconnect | Shipped |
| Project shares and sticky removal               | Shipped |
| Lexical retrieval and typed evidence            | Shipped |
| Bounded context packs                           | Shipped |
| Cited answers from an authorized pack           | Shipped |
| Planner and capability registry (review only)   | Shipped |
| Approved draft summary (one use, expires)       | Shipped |
| Project invitations, activity, and handoff      | Shipped |
| Postgres dependency edges                       | Shipped |
| Unattended execution                            | Later   |
| Embeddings or a graph database                  | Later   |

Product direction: [blueprint](docs/product/hive-eye-detailed-development-blueprint.html). Authorization limits for this release: [launch notes](docs/security/launch-notes.md).

## Checks

Every pull request and every push to `main` runs [CI](https://github.com/maannaan/Hive/actions/workflows/ci.yml). The lanes match the tests in this repository. They are not a desktop smoke matrix.

| Lane              | What it proves                                                                                          |
| ----------------- | ------------------------------------------------------------------------------------------------------- |
| preflight         | Lint and formatting                                                                                     |
| typecheck + build | Strict TypeScript, then production builds                                                               |
| unit tests        | Domain rules, contracts, connector scans, and API unit tests                                            |
| integration       | Identity, shares, retrieval, packs, answers, plans, drafts, team, and dependency edges against Postgres |
| CI                | The four lanes above all passed                                                                         |

The Temporal workflow test runs in its own CI worker lane alongside Postgres and `hive-worker`, and can also be run locally with `pnpm infra:up`. For Postgres, Temporal, connector, or migration recovery steps, see the [recovery notes](docs/development/local-setup.md#recovery).

## Quick start

Requirements: Node.js 24, pnpm 9, and Docker.

```bash
git clone https://github.com/maannaan/Hive.git
cd Hive
cp .env.example .env
pnpm install
pnpm infra:up
pnpm db:migrate
```

Start the three processes in separate terminals:

```bash
pnpm --filter @hive/hive-api start
pnpm --filter @hive/hive-worker start
pnpm --filter @hive/eye-web dev
```

| Surface                  | URL                                                  |
| ------------------------ | ---------------------------------------------------- |
| Eye                      | http://localhost:3000                                |
| API, health, and OpenAPI | http://localhost:3010 (`/health`, `/ready`, `/docs`) |
| Temporal UI              | http://localhost:8080                                |

In Eye, register, create an organization and a project, then register a workspace. Copy the enrollment code when it appears. It is shown once.

```bash
pnpm --filter @hive/hive-connector build
pnpm --filter @hive/hive-connector start -- enroll <enrollmentCode>
pnpm --filter @hive/hive-connector start -- connect --root /path/to/workspace
pnpm --filter @hive/hive-connector start -- preview
pnpm --filter @hive/hive-connector start -- sync --approve
```

Turn on `shareFiles` and `shareToProject` for that workspace before expecting document text in the project. Then query evidence in Eye and use **Ask Hive**. Leave the optional model variables in `.env.example` unset to stay on excerpt answers.

Full local setup: [docs/development/local-setup.md](docs/development/local-setup.md).

## Development

`main` is the stable line. Feature work starts from `main` on its own branch and merges after tests and review. See [CONTRIBUTING.md](CONTRIBUTING.md).

| Script                              | Purpose                             |
| ----------------------------------- | ----------------------------------- |
| `pnpm dev`                          | Run package and app dev tasks       |
| `pnpm build`                        | Production builds                   |
| `pnpm test`                         | Unit tests                          |
| `pnpm typecheck`                    | Strict TypeScript                   |
| `pnpm lint`                         | ESLint                              |
| `pnpm format`                       | Prettier                            |
| `pnpm infra:up` / `pnpm infra:down` | Local Postgres and Temporal         |
| `pnpm db:migrate`                   | Apply Drizzle migrations            |
| `pnpm db:generate`                  | Generate migrations from the schema |

Integration tests need Postgres:

```bash
set -a && source .env && set +a
HIVE_INTEGRATION=1 pnpm --filter @hive/hive-api test
```

The worker must be running for the Temporal workflow test to reach completion.

```text
apps/
  hive-api/          HTTP API
  hive-worker/       Temporal worker
  eye-web/           Eye
  hive-connector/    Local connector
packages/
  domain/            Types and invariants
  contracts/         Shared Zod schemas
  database/          Drizzle schema, client, migrations
  config/            Validated environment
  observability/     Logging and correlation ids
infrastructure/docker/   Postgres and Temporal
docs/                    Architecture, product blueprint, setup
```

## Security

- Eye receives no database credentials.
- Secrets stay in environment variables. See `.env.example`.
- Question text, answers, claims, and pack bodies are redacted in logs.
- A configured model sees the question and the included pack items. It does not receive a database handle or a share id to resolve.
- Sticky removal from a project does not revoke workspace-local reads for an organization member. That limit is documented in the [launch notes](docs/security/launch-notes.md).

Report a vulnerability through [GitHub security advisories](https://github.com/maannaan/Hive/security/advisories/new). Do not include exploit detail in a public issue. See [SECURITY.md](SECURITY.md).

## License

[Apache License 2.0](LICENSE).
