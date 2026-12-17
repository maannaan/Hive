# Contributing to Hive

Hive is an open-core platform for authorized shared project context. `main` is the stable line. Work lands there after tests and review.

## Setup

You need Node.js 24 (`nvm use` reads `.nvmrc`), pnpm 9, and Docker.

```bash
git clone https://github.com/maannaan/Hive.git
cd Hive
cp .env.example .env
pnpm install
pnpm infra:up
pnpm db:migrate
```

Run the API, the worker, and Eye in separate terminals:

```bash
pnpm --filter @hive/hive-api start
pnpm --filter @hive/hive-worker start
pnpm --filter @hive/eye-web dev
```

Eye is http://localhost:3000. The API is http://localhost:3010. The longer path, including the connector, is in [docs/development/local-setup.md](docs/development/local-setup.md).

## Where to read first

- [docs/architecture/system-overview.md](docs/architecture/system-overview.md) — processes and dependency direction.
- [docs/architecture/repository-structure.md](docs/architecture/repository-structure.md) — what each app and package owns.
- [docs/security/launch-notes.md](docs/security/launch-notes.md) — what this release authorizes, and what a project removal does not revoke.
- [docs/product/hive-eye-detailed-development-blueprint.html](docs/product/hive-eye-detailed-development-blueprint.html) — product direction beyond the current release.

Eye calls the Hive API. It does not import `@hive/database`.

## The bar for a change

- Branch from current `main`. Do not commit feature work directly on `main`.
- A behavior change comes with a test that fails without it. Domain rules belong in `packages/domain` with unit tests. Authorization and tenant boundaries belong in an integration test under `apps/hive-api`, run with `HIVE_INTEGRATION=1`.
- A change that touches auth, shares, retrieval, assembly, or answers needs a look at [docs/security/launch-notes.md](docs/security/launch-notes.md). Do not widen what a model, a client, or a stolen id can read.
- Evidence and share ids stay references. Resolve them through the existing getters.
- Commits follow the history already on `main`: `feat:`, `fix:`, `docs:`, or `chore:`, with the reason in the subject.
- Run `pnpm typecheck`, `pnpm test`, `pnpm lint`, and `pnpm format:check` before opening a pull request. Integration tests need Postgres. The workflow integration test also needs the worker. GitHub Actions runs the same gate, except the Temporal workflow test, which stays local until CI starts the worker.

```bash
pnpm typecheck
pnpm test
pnpm lint
pnpm format:check
set -a && source .env && set +a
HIVE_INTEGRATION=1 pnpm --filter @hive/hive-api test
```

## Security reports

Use a [GitHub security advisory](https://github.com/maannaan/Hive/security/advisories/new). Details are in [SECURITY.md](SECURITY.md).

## License

Contributions are licensed under the [Apache License 2.0](LICENSE) of the project.
