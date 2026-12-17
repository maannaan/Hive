# Phase transition reconciliation

Inspection date: 2026-12-16. Source of truth is the tree at `main`, not the README alone. No application code, schema, migrations, contracts, or existing documents were changed. No branch, commit, push, or pull request was created.

## Repository state

| Check          | Result                                                                                                                          |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| Current branch | `main`, clean, tracking `origin/main`                                                                                           |
| `main` HEAD    | `95120506cfe43494d6272c2fb19947f6ed8de437` — `docs: present Hive as an open-source project`                                     |
| Tag `v0.1.0`   | `549f4c84c0adb394f702e1c84375fa97ddf4964d` — `feat: add pack-bounded context answers`                                           |
| Default branch | `main`                                                                                                                          |
| `main` vs tag  | `main` is the tag plus one documentation commit (`9512050`: README, `CONTRIBUTING.md`, `SECURITY.md`). No product code differs. |

`feat/m5-context-query-evidence` (`371da52`), `feat/m6-context-assembly` (`f336596`), and `release/v1` (`549f4c8`) are all ancestors of `main`. `git log main..<branch>` is empty for each. They do not hold unmerged work. Keep them as history. Do not revive them as the base for Phase 6.

Working tree at inspection: clean, before this report.

## Shipped baseline, verified in code

`main` contains the intended v0.1.0 product. Each row was checked in schema, routes, domain or service code, and tests.

| Capability                                                | Where it lives                                                                                                                                                                                                                                                                                                                                     | Tests                                                                                                        |
| --------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Identity, organizations, projects, workspaces, enrollment | [apps/hive-api/src/routes/identity.ts](../../apps/hive-api/src/routes/identity.ts). Tables `users`, `organizations`, `organization_memberships`, `projects`, `workspaces`, `workspace_enrollment_codes`, `workspace_credentials`                                                                                                                   | `identity.integration.test.ts`                                                                               |
| Connector preview, approval, sync, disconnect, revoke     | `POST …/context/preview`, `…/approvals`, `…/sync`, `…/disconnect` in [apps/hive-api/src/routes/context.ts](../../apps/hive-api/src/routes/context.ts). `POST …/workspaces/:workspaceId/revoke` in the identity routes. Tables `workspace_sync_runs`, `workspace_context_items`                                                                     | `context.integration.test.ts`, connector unit tests                                                          |
| Project shares and sticky removal                         | [apps/hive-api/src/routes/project-context.ts](../../apps/hive-api/src/routes/project-context.ts). `project_context_shares.user_removed_at`                                                                                                                                                                                                         | `project-context.integration.test.ts`                                                                        |
| Lexical retrieval and `context_evidence.v1`               | [apps/hive-api/src/services/retrieval.ts](../../apps/hive-api/src/services/retrieval.ts), [packages/contracts/src/evidence.ts](../../packages/contracts/src/evidence.ts), [packages/domain/src/evidence.ts](../../packages/domain/src/evidence.ts). Routes `POST …/projects/:projectId/context/query` and the workspace equivalent                 | `retrieval.integration.test.ts`, `context-query.integration.test.ts`, `packages/domain/src/evidence.test.ts` |
| Bounded `context_pack.v1`                                 | [packages/domain/src/context-pack.ts](../../packages/domain/src/context-pack.ts): max 10 items, 4096 UTF-16 units per item, 16384 total, omission `bounds_exceeded` (no silent truncation). Service [apps/hive-api/src/services/context-assemble.ts](../../apps/hive-api/src/services/context-assemble.ts). Routes `POST …/context/assemble`       | `context-pack.test.ts`, `context-assemble.integration.test.ts`                                               |
| `context_answer.v1`                                       | [packages/domain/src/context-answer.ts](../../packages/domain/src/context-answer.ts), [apps/hive-api/src/services/context-answer.ts](../../apps/hive-api/src/services/context-answer.ts). The service calls `assembleProjectContextPack` / `assembleWorkspaceContextPack`, then answers only from `included` items. Routes `POST …/context/answer` | `context-answer.test.ts`, `context-answer.integration.test.ts`                                               |
| Eye evidence, pack, and Ask Hive                          | [apps/eye-web/src/components/identity-console.tsx](../../apps/eye-web/src/components/identity-console.tsx) calls `queryProjectContextEvidence`, `assembleProjectContextPack`, and `answerProjectContext`                                                                                                                                           | No Eye component test. API integration covers the same project routes                                        |
| Temporal demo tasks                                       | Tables `tasks` and `task_events` from migration `0000`. Routes `POST /api/v1/workflows/demo` and `GET /api/v1/workflows/:workflowId` in [apps/hive-api/src/app.ts](../../apps/hive-api/src/app.ts)                                                                                                                                                 | `workflow.integration.test.ts` (needs the worker), `packages/domain/src/invariants.test.ts`                  |

There is no `graph_nodes` table, no planner package, no capability registry, and no invitation route.

## M6 status

M6 is fully merged. Commit `f336596` (`feat: add deterministic context assembly`) is an ancestor of `main` and of tag `v0.1.0`.

Present on `main`:

- [packages/contracts/src/context-pack.ts](../../packages/contracts/src/context-pack.ts)
- [packages/domain/src/context-pack.ts](../../packages/domain/src/context-pack.ts) and its unit test
- [apps/hive-api/src/services/context-assemble.ts](../../apps/hive-api/src/services/context-assemble.ts)
- [apps/hive-api/src/routes/context-assemble.ts](../../apps/hive-api/src/routes/context-assemble.ts)
- [apps/hive-api/src/context-assemble.integration.test.ts](../../apps/hive-api/src/context-assemble.integration.test.ts)
- [docs/development/milestone-6-plan.md](milestone-6-plan.md), [milestone-6-completion-report.md](milestone-6-completion-report.md), [milestone-6-security-audit.md](milestone-6-security-audit.md)

M6 did not add a migration. Sticky removal’s column arrived earlier, in `0004_productive_landau.sql`. Assembly is an ephemeral response over existing getters.

The completion report still names the branch `feat/m6-context-assembly`. That was true when it was written. The commit is now on `main`.

## Migrations

Five Drizzle migrations, journaled under `packages/database/drizzle/`:

| File                         | What it introduces                                                                                 |
| ---------------------------- | -------------------------------------------------------------------------------------------------- |
| `0000_lush_runaways.sql`     | `organizations`, `users`, `projects`, `workspaces`, `tasks`, `task_events`, `task_status`          |
| `0001_overjoyed_viper.sql`   | Memberships, tokens, enrollment codes, credentials, audit events, workspace status and permissions |
| `0002_majestic_kid_colt.sql` | `workspace_context_items`, `workspace_sync_runs`                                                   |
| `0003_lush_xorn.sql`         | `project_context_shares`                                                                           |
| `0004_productive_landau.sql` | `user_removed_at`                                                                                  |

Retrieval, evidence, assembly, and answers added no tables. Phase 6 will need its own migration if plans are stored. Do not overload `tasks`.

## Documentation vs code

Current product docs match the code:

- [README.md](../../README.md) status table matches the routes above. Later rows (planner, unattended execution, invitations, embeddings, graph database) are absent from the code.
- [CONTRIBUTING.md](../../CONTRIBUTING.md) matches the required branch workflow.
- [SECURITY.md](../../SECURITY.md) and [docs/security/launch-notes.md](../security/launch-notes.md) match the answer service: pack-only model input, ids are not capabilities, sticky removal does not revoke workspace-local reads.

Stale if read as the current tree:

- [docs/architecture/system-overview.md](../architecture/system-overview.md) still says Eye “presents status and placeholders” and describes only the demo workflow. Eye now queries evidence, assembles packs, and renders answer text. The overview does not mention shares, retrieval, assembly, or answers.
- [docs/development/milestone-6-plan.md](milestone-6-plan.md) says local `main` is `0161c6e` and that remote `main` does not exist. That was the state before the release. `main` is now `9512050` and is the GitHub default branch.
- [docs/development/milestone-4-security-audit.md](milestone-4-security-audit.md) says Eye does not render snippets. The project console now renders pack `contentText` and answer claim text as React text.

These historical files were left unchanged.

Eye gap, smaller than the README implies: the console wires project query, project assemble, and project answer. [apps/eye-web/src/lib/api-client.ts](../../apps/eye-web/src/lib/api-client.ts) also exports workspace query and workspace assemble, and nothing in `apps/eye-web` calls them. Workspace answer exists on the API only. There is no `answerWorkspaceContext` client function.

## Security decisions still open

Accepted and implemented, do not reopen inside Phase 6:

- L1: sticky project removal hides an item from project discovery, project assembly, and project answers. An organization member can still read that active item through the workspace-local getter. [docs/security/launch-notes.md](../security/launch-notes.md). Milestone 6 recorded this as accepted and asked for an ADR before a later intelligence phase. That ADR does not exist.
- Evidence and share ids are not capabilities. Assembly and answer load rows again through `getSharedProjectContext` and `getContextItem`.
- The optional answer model receives `question` plus included `{ contextItemId, title, contentText }`. On failure or ungrounded claims, the service falls back to excerpts. Domain code drops claims whose text is not in the named item and drops ids outside the pack without echoing their text.

Not built, and still deferred:

- Project invitations. Membership roles `owner`, `admin`, and `member` exist in `0001`. Milestone 1 recorded no invite or join flow. README still lists invitations as later.
- Separate read, write, execute, and administer permissions beyond workspace JSON flags (`shareContext`, `shareFiles`, `shareToProject`, `allowInboundSync`, and related flags).
- Scoped, expiring approval for a model-proposed action. Sync-run approval tokens are for connector publish, not for a planner step.
- Rate limits, export, deletion, and prompt-injection tests on repository text. Blueprint Phase 9.

## Phase 6 boundaries

Product order, unchanged:

1. Planner and capability registry.
2. One bounded approved draft action.
3. Team invitations and handoff.
4. PostgreSQL dependency impact.
5. Beta hardening.

Phase 6 is only item 1. Nothing executes.

Reuse:

- Call the existing assemble functions. Do not add a retriever and do not query past the pack.
- Follow [apps/hive-api/src/services/context-answer.ts](../../apps/hive-api/src/services/context-answer.ts): the model, if configured, sees the question and included pack text only. It must not receive a database handle, a share id, or a resolver.
- Validate the plan in `packages/domain` before it is stored or shown. Reject unknown capabilities, missing acceptance checks, and cyclic dependencies. A step that cites an id outside the pack is invalid.
- Store plans in new tables when persistence is required. `tasks` and `task_events` are the demo Temporal workflow: `name`, `status`, `temporal_workflow_id`, and an event payload. They are not a plan, a capability registry, or team task ownership.
- Eye may render the plan as text for review, the same way it renders answer claims. Do not add an execute control.

Out of scope for this phase: draft issue or draft summary execution, approval expiry, invitations, `graph_nodes` / `graph_edges`, Neo4j, pgGraph, HydraDB, Graphify, GraphiPy, embeddings, and a second retrieval path.

## Branch

- Name: `feat/phase-6-planner-registry`
- Base: `9512050` on `main` (includes the documentation commit; do not base on the tag alone if the README should match the branch point, and do not base on `feat/m6-context-assembly` or `release/v1`)
- Do not commit the implementation on `main`.
- After tests and review, push the feature branch and merge through a pull request. Start the draft-action phase from the updated `main`.

This report is the only file added for the reconciliation. It is not committed.

## Risks and tests Phase 6 should add

| Risk                                                | Test                                                                                                                                                                                     |
| --------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Planner reads more than the pack                    | Service test or review assertion: the model payload is question plus included items, matching the answer adapter. No `Database` import in the planner function beyond the assemble call. |
| Cross-tenant or stolen share id becomes a plan      | Integration: Bob planning Alice’s project returns 403. Bob planning with Alice’s share id inside Bob’s project yields no Alice content.                                                  |
| Sticky-removed evidence reappears in a plan         | Integration: after `DELETE …/shared-context/:shareId`, a project plan does not contain that body.                                                                                        |
| Invented capability or step                         | Domain unit: unknown capability name rejected. Cycle rejected. Step citing an id outside the pack rejected. Empty pack does not produce a fabricated plan.                               |
| Accidental execution                                | Route test: Phase 6 endpoints do not write connector sync, workflow start, or task status transitions.                                                                                   |
| L1 mistaken for a revoke                            | Do not change workspace-local ACL in this phase. State that in the phase note.                                                                                                           |
| Historical docs send the next tab to the wrong base | Use this report and `git rev-parse HEAD`, not the M6 plan’s branch table.                                                                                                                |

Also run the existing gate on the feature branch: `pnpm typecheck`, `pnpm test`, `pnpm lint`, `pnpm format:check`, and `HIVE_INTEGRATION=1 pnpm --filter @hive/hive-api test` with Postgres. The workflow integration test still needs `hive-worker`. There is no GitHub Actions workflow in the tree, so that gate is local until CI is added.
