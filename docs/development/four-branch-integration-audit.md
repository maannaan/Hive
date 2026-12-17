# Four-branch integration and security audit

Audit date: 2026-12-16. Read-only review of the local stack on `feat/phase-4-postgres-edges` (`92de244`). No application code was changed, and no branch was committed, pushed, merged, or rebased.

## Recommendation

**Ready after fixes.**

The four commits form one linear stack, migrations apply cleanly on an empty database, and the typecheck, build, lint, unit tests, and integration tests pass. Do not merge until approval use is atomic, unused approvals can be revoked or the missing revoke control is explicitly accepted, and dependency paths reject traversal instead of storing it. `pnpm format:check` also fails on the new Drizzle snapshots.

## Git topology and merge order

`main` is `9512050` (`docs: present Hive as an open-source project`), parent `549f4c8` (tag `v0.1.0`).

The four branches are not siblings. Each commit has exactly one parent, and each branch pointer sits on that commit:

```text
9512050 main
   └─ 7f1352a feat/phase-6-planner-registry
        └─ ab19262 feat/phase-7-draft-approval
             └─ ecd9539 feat/phase-8-team-invites
                  └─ 92de244 feat/phase-4-postgres-edges  (HEAD)
```

| Branch                          | Commit    | Parent    | Commits not in parent                                       |
| ------------------------------- | --------- | --------- | ----------------------------------------------------------- |
| `feat/phase-6-planner-registry` | `7f1352a` | `9512050` | Planner, `context_plans`, migrations `0005` and `0006`      |
| `feat/phase-7-draft-approval`   | `ab19262` | `7f1352a` | Draft approval, migration `0007`                            |
| `feat/phase-8-team-invites`     | `ecd9539` | `ab19262` | Invitations, work items, membership check, migration `0008` |
| `feat/phase-4-postgres-edges`   | `92de244` | `ecd9539` | `graph_nodes` / `graph_edges`, migration `0009`             |

Integration order is that parent chain. Merging a later branch onto `main` without its ancestors is not possible without a rewrite. Merging only `7f1352a` is a complete planner release. The tip `92de244` already contains all four features.

Each branch adds one feature commit. None of the four commits edit `apps/hive-api/src/services/retrieval.ts`, the answer or assembly services, or the share-removal implementation. Phase 8 does change shipped authorization: `requireProjectAccess` and `requireWorkspaceAccess` now require a `project_memberships` row when the organization role is `member`. Owners and admins still see every project in the organization. Identity, retrieval, assembly, answer, and project-context integration tests passed on the tip, so the owner path used by existing tests still holds.

Migrations `0005` through `0009` are appended once in `packages/database/drizzle/meta/_journal.json`. `0005` creates the plan tables. `0006` only adds `context_plans.pack_excerpts`. They do not collide. There is no second copy of a table.

## Phase 6 — planner and capability registry

Verified on `7f1352a` and still true at the tip.

The route accepts evidence refs, including share ids, and passes them to `assembleProjectContextPack` / `assembleWorkspaceContextPack`. `planFromItems` then receives only the included pack items (`contextItemId`, `title`, `contentText`). `proposeDeterministicPlan` and `planFromProposal` do not take a database handle or a share id. The optional model request posts the question and those three fields. The database is used after the plan exists, to store it.

`validateContextPlan` rejects an unknown capability, an empty proposed plan, a step without a title or acceptance check, a cited id outside the pack, a missing dependency, a self-dependency, and a cycle (`dependenciesAreAcyclic`). A failed model proposal is dropped and the deterministic plan is used. An empty or unmatched pack is stored as `uncertain` with no steps. Domain tests cover these cases (`packages/domain/src/context-plan.test.ts`, 8 tests).

The phase 6 commit has no execution route. Eye calls `POST /api/v1/projects/:projectId/context/plan` and renders the returned goal and steps. On the current Eye dev server, proposing a plan for the existing Launch Project returned status `proposed` and one `draft_summary` step. Execution arrives only in phase 7, and only for `draft_summary`.

## Phase 7 — draft approval

`APPROVAL_TTL_MS` is 15 minutes. `approvalUsability` returns `expired` when `expiresAt` is not in the future and `used` when `usedAt` is set. A second sequential write of the same approval returns 409. The integration test covers that second write, a `draft_issue` approval rejected with 400, another user's approval request rejected with 403, and a new approval rejected with 409 after sticky removal.

`writeDraftForApproval` inserts `action_drafts` with `status = pending` and `body = ''` before it updates the body and sets `status = written`. Those are separate statements, so a crash after the insert leaves `pending`, not `written`. `usedAt` is set only after the body update. A crash in that window does not mark an empty draft as successfully used.

Sticky removal is checked again in `loadStep` through `isShareDiscoverable` before the body is written. The stored pack excerpt is not used once the cited share is no longer discoverable. Writing into another project is blocked by `requireProjectAccess` plus `approval.projectId` / `approval.workspaceId` matching the route, and by `requestedByUserId`.

### Findings

| Severity | Location                                            | Finding                                                                                                                                                                                                                                                                                                                                                                                                   |
| -------- | --------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Medium   | `apps/hive-api/src/services/context-draft.ts:253`   | Approval use is not atomic. `usedAt` is checked, then the draft is written, then `usedAt` is set with an unconditional update. Two overlapping requests can both pass the check. The unique index `action_drafts_approval_id_uidx` keeps a single draft row, but the loser continues and both callers can receive `status: written`. The integration test only retries after the first call has finished. |
| Medium   | `packages/database/src/schema.ts` `actionApprovals` | There is no revoked state and no revoke route. An unused approval remains usable until the 15-minute expiry. Expired approvals are rejected in code. Revoked approvals cannot be rejected because they cannot be revoked.                                                                                                                                                                                 |
| Low      | `apps/hive-api/src/services/context-draft.ts:302`   | If the process dies after the draft is `written` and before `usedAt` is set, a retry succeeds again. The stored body is still the draft, not an empty success, but the approval is not single-use across that crash window. No test injects that crash.                                                                                                                                                   |

Missing tests, not separate defects: no integration test advances the clock to expire an approval, no test submits another user's approval id to the write route, and no test writes an approval that was issued before sticky removal. The code paths for those three checks exist.

## Phase 8 — invitations, activity, and handoff

Every team route uses `requireUserAuth`. After a syntactically valid body, the live API returns 401 without a bearer token.

`inviteToProject` calls `requireProjectWriteAccess`, so only an organization owner or admin can invite. The invitation stores one `projectId`. Accept inserts an organization membership with role `member` only when the user has none, then one `project_memberships` row for that project. `listProjectsForOrganization` returns every project to owners and admins, and only membership rows to members. `requireProjectAccess` and `requireWorkspaceAccess` apply the same split, so a member does not pass by knowing another project's id.

The integration test registers three users. Before accept, Bob receives 403 on project A. After accept, Bob's project list is only A. Alice still receives A and B. Bob receives 403 on B's work items and on B's activity. Bob's `/api/v1/activity` feed contains the handoff and does not contain project B. Carol receives 403. Handoff to Carol, who has no access, returns 403. Handoff to Alice, who does, returns 200. Activity responses omit metadata and the work-item details string.

Existing accounts are looked up by lowercased email. A missing account returns 404 `No account uses that email`. The invitation id is not enough to accept: the caller's email must match, otherwise the response is 404.

### Findings

| Severity | Location                                     | Finding                                                                                                                                                                                                                                                                                                                                                                                      |
| -------- | -------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Low      | `apps/hive-api/src/services/team.ts:116`     | An owner or admin can learn whether an email already has an account. The lookup is parameterized. This is existence disclosure, not a cross-tenant read.                                                                                                                                                                                                                                     |
| Low      | `apps/hive-api/src/services/team.ts:190`     | Accept is not one transaction, and the status update is not conditional on `pending`. Two overlapping accepts can both insert the same membership and both mark the invitation accepted. That does not grant a second project. A failure between the organization insert and the project insert could leave a `member` with no project, which the new filter correctly shows as no projects. |
| Low      | `apps/hive-api/src/team.integration.test.ts` | Not covered: a project member calling the invite route, a member handing off an item they do not own, invitation expiry, and a user who already owns a different organization. The service checks those cases.                                                                                                                                                                               |

Organization owners and admins keep organization-wide project visibility. That is the intended exception. Role `member` is the new restricted path. There is no product flow on `main` that creates `member` rows, so this does not take projects away from current owners. A database that already contains `member` rows would lose project access until those users are invited.

## Postgres dependency edges

`dependencyReferences` records an edge only when one item's content contains another item's relative path as a bounded string. The unit test shows `ops/app.ts` depending on `ops/lib.ts`, and `notes.md` saying "lib" producing no edge. The integration test records one edge, returns the label `ops/app.ts` for `ops/lib.ts`, returns 403 for the other user, and returns an empty dependent list after sticky removal without requiring a refresh.

`listProjectDependents` loads the caller's currently discoverable items and skips any hop whose context item is not in that set. It does not enqueue that hop, so a removed share cannot be used as a bridge. Edges and nodes are queried with the route's `projectId` after `requireProjectAccess`. A context item that is not discoverable in that project returns 404. There is no in-process cache. Eye fetches with `cache: 'no-store'`. Stale edge rows can remain until the next refresh; the read path does not return them after the share is gone.

The connector rejects `..` and absolute paths before it reads the disk (`apps/hive-connector/src/scan/paths.ts`). The Hive API sync contract accepts any `relativePath` up to 2000 characters. The graph code does not normalize or reject those strings.

### Findings

| Severity | Location                                      | Finding                                                                                                                                                                                                                                                                                                         |
| -------- | --------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Medium   | `packages/domain/src/dependencies.ts:12`      | Paths are not normalized, and traversal is not rejected. `isStructuralPath` is true for any path containing `/` or `.`, which includes `../secret` and `foo/../../other`. A sync payload that bypasses the connector check is stored and can become a graph label. The graph does not read the host filesystem. |
| Low      | `packages/domain/src/dependencies.ts:18`      | The end boundary treats `.` as a terminator. Content containing `ops/lib.ts.bak` matches a target path of `ops/lib.ts`. That creates an extra edge inside the same authorized project. It does not cross a project boundary.                                                                                    |
| Low      | `apps/hive-api/src/routes/dependencies.ts:31` | `GET /dependencies` sets no `Cache-Control`. The service recomputes authorization every call. A shared cache in front of the API could still retain a dependent list after sticky removal.                                                                                                                      |

## Live API on port 3010

`GET /api/v1/health` returned 200 `{"status":"ok","service":"hive-api"}`.

With a valid JSON body and no bearer token, these returned 401:

- plan approval and draft write, project and workspace
- create invitation, list invitations, accept invitation
- list activity, project activity, list work items
- create work item, handoff
- record dependencies and query dependencies

`POST` plan with an empty evidence array returned 400 from request validation before the auth handler. That reveals the schema to an anonymous caller. It does not return project data. The same pattern applies to other new `POST` routes when the body is missing required fields.

No `Cache-Control` header was present on these responses.

## Test results

Commands were run on `92de244` with the working tree containing this audit and the untracked reconciliation note.

| Command                                                           | Result                                                                                                                                                                     |
| ----------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm typecheck`                                                  | Pass. 9 packages.                                                                                                                                                          |
| `pnpm lint`                                                       | Pass. 14 tasks.                                                                                                                                                            |
| `pnpm format:check`                                               | Fail. 7 files. See below.                                                                                                                                                  |
| `pnpm test`                                                       | Pass. Integration tests skipped because Turbo does not forward `HIVE_INTEGRATION`. Domain 58, API unit 6 passed and 19 skipped, plus the other package suites.             |
| `HIVE_INTEGRATION=1 pnpm --filter @hive/hive-api exec vitest run` | Pass. 13 files, 25 tests, including workflow, identity, context security, retrieval, assembly, answer, plan/draft, team, and dependencies. The worker was already running. |
| `HIVE_INTEGRATION=1 pnpm --filter @hive/database exec vitest run` | Pass. Schema test and database health.                                                                                                                                     |
| `pnpm build`                                                      | Pass. 9 packages, including Eye.                                                                                                                                           |
| Clean migrate                                                     | Pass. See below.                                                                                                                                                           |

`pnpm format:check` reported:

- `packages/database/drizzle/meta/_journal.json`
- `packages/database/drizzle/meta/0005_snapshot.json` through `0009_snapshot.json`
- `docs/development/phase-transition-reconciliation.md` (untracked, not in the four commits)

There is no GitHub Actions workflow in the tree. `CONTRIBUTING.md` still requires `pnpm format:check` before a pull request.

### Clean database

Created `hive_audit_clean` on the local Postgres server, ran `pnpm --filter @hive/database migrate` with that database URL, then dropped the database. All 10 journal entries applied (`0000` through `0009`). The resulting public schema has 23 tables, including `context_plans.pack_excerpts`, `action_approvals`, `action_drafts`, `project_invitations`, `project_memberships`, `work_items`, `graph_nodes`, and `graph_edges`. Unique indexes present: `action_drafts_approval_id_uidx`, `project_memberships_project_user_uidx`, `graph_nodes_project_item_uidx`, `graph_edges_from_to_kind_uidx`.

Postgres logged one identifier truncation notice for an existing project-share foreign-key name. The migrate command still exited successfully. That notice is older than these four branches.

The development database was not dropped or rewritten.

## Persistence risks

- Apply `0005` then `0006`. A database that already ran a hand-edited `0005` containing `pack_excerpts` would fail on `0006`. The committed `0005` does not contain that column.
- `0007`, `0008`, and `0009` are additive. They do not alter the retrieval tables or `project_context_shares`.
- Plan rows keep `pack_excerpts` after sticky removal. Draft execution re-checks the share before copying them. The excerpt text remains in `context_plans` until the plan row is deleted.
- Refreshing dependencies deletes the project's edges and nodes and then inserts the new set. A concurrent read can briefly see an empty graph. It cannot see another project's edges.
- Accepting an invitation writes organization membership and project membership as separate statements.

## Missing tests

- Concurrent approval writes, and a crash between `written` and `usedAt`.
- Expired approval against the database, and any revoke behavior once it exists.
- Use of an approval id issued to another user, or issued for another project.
- Write of an approval after the cited share is removed, as distinct from requesting a new approval.
- Project member denied from invite, and denied from handing off someone else's work item.
- Invitation expiry and accept by the wrong account.
- A relative path containing `..`, an absolute path, and a dotted suffix such as `ops/lib.ts.bak`.
- A dependent walk of more than one hop where the middle item is no longer shared.
- `Cache-Control` or an equivalent assertion that dependency reads are not cacheable.

## What is sound

- The merge order is unambiguous and each commit stays inside its feature, aside from the intentional member-access change in phase 8.
- The planner does not receive a database handle or a share id. Unknown capabilities, missing dependencies, and cycles are rejected. Phase 6 stores a reviewable plan and does not execute it.
- One capability, `draft_summary`, can write a draft. `draft_issue` cannot. The draft row is inserted empty before the body is stored. Sticky removal blocks a later approval. Cross-tenant callers receive 403.
- Invitations grant one project. Members do not see another project's activity or work items. Handoff requires the target to already have project access. Owners and admins still see the whole organization.
- Dependency edges are exact path mentions, not shared words. Each returned hop is checked against the caller's current shares. Sticky removal hides the dependent on the next read. Queries are scoped to one authorized project.
- The full integration suite on the stacked tip passed, including the older context, retrieval, and identity tests.

---

## Phase 9 Security and Recovery Review

Review date: 2026-12-17. Independent read-only security and recovery review of `feat/phase-9-beta-hardening` (branched from `feat/phase-4-postgres-edges` at `bbc7fd9`). No application code was modified during this review, and no branch was committed, pushed, merged, or rebased.

### Final Merge Recommendation

**Hold for CI + targeted remediation before beta merge.**

All unit tests, lint, typecheck, formatting (`pnpm format:check`), and production builds pass locally. However, Postgres and Temporal integration tests (`HIVE_INTEGRATION=1`) were **not** executed locally because Docker/Colima was unavailable, and two Medium-severity issues (unbounded in-memory rate-limit map and `users.id` cascade-deleting shared `context_plans`/`work_items`/`project_invitations` on account deletion) should be addressed or explicitly accepted before opening beta traffic.

### Findings and Severity

| Severity   | Area                    | Files & Functions                                                                                                                                                                                                                                                       | Finding                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| ---------- | ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Medium** | Rate limiter            | `apps/hive-api/src/plugins/rate-limit.ts` (`createRateLimitPreHandler`, `getStore`)                                                                                                                                                                                     | **Unbounded memory growth**: `appStores` `Map<string, Bucket>` never evicts expired entries (`resetAt <= now` is only overwritten if the same `bucketKey` returns). Sustained requests from many distinct IPs or users grow the map indefinitely.                                                                                                                                                                                                                                                                                                                          |
| **Medium** | Account deletion        | `packages/database/src/schema.ts` (`contextPlans.createdByUserId`, `actionApprovals.requestedByUserId`, `projectInvitations.invitedByUserId`, `workItems.ownerUserId`, `workItems.createdByUserId`); `apps/hive-api/src/services/auth-service.ts` (`deleteUserAccount`) | **Shared project artifact cascade & non-transactional delete**: Deleting a row from `users` preserves `organizations` and `projects`, but FK `onDelete: 'cascade'` silently deletes `contextPlans`, `actionApprovals`, `projectInvitations`, and `workItems` created/owned by that user in shared projects. Also, `deleteUserAccount` executes 5 statements without `db.transaction`.                                                                                                                                                                                      |
| **Low**    | Rate limiter / Proxy IP | `apps/hive-api/src/app.ts` (`buildApp`), `apps/hive-api/src/plugins/rate-limit.ts`                                                                                                                                                                                      | **Reverse-proxy IP collapsing**: `Fastify` is constructed without `trustProxy`. Behind a reverse proxy/load balancer, `request.ip` resolves to the proxy IP for all clients, causing all users to share one `10/min` `auth.register` and `20/min` `auth.login` bucket. Multi-process/multi-replica deployments also multiply effective limits because the store is in-process.                                                                                                                                                                                             |
| **Low**    | Approval lifecycle      | `apps/hive-api/src/services/context-draft.ts` (`writeDraftForApproval`, `revokeProjectDraftApproval`)                                                                                                                                                                   | **Crash window after claim & no workspace-level revoke**: `writeDraftForApproval` atomically claims `usedAt` before inserting/updating `actionDrafts` without wrapping both in `db.transaction`. A process crash after claim and before `status = 'written'` permanently consumes the approval (no retry bypass, but requires requesting a new approval). Additionally, `revokeProjectDraftApproval` only covers project-scoped approvals; workspace-scoped approvals have no revoke route.                                                                                |
| **Low**    | Dependency paths        | `packages/domain/src/dependencies.ts` (`isSafeRelativePath`, `dependencyReferences`), `apps/hive-api/src/services/context.ts`                                                                                                                                           | **Ingestion vs. graph-time check & encoding**: `isSafeRelativePath` rejects `\0`, `/`, `\`, `C:\`, empty segments, `.`, and `..`, and splits on `[/\\]`. It does not URL-decode (`%2e%2e`) or Unicode-normalize, and is applied at `dependencyReferences` rather than at `context/preview` / `context/sync` ingestion. Because Hive never reads the host filesystem from stored `relativePath` and matches exact substrings in Postgres, encoded traversal cannot escape the workspace, though mixed `/` vs `\` paths would not match connector-normalized `/` references. |
| **Info**   | CI worker lane          | `.github/workflows/ci.yml` (`worker-integration`)                                                                                                                                                                                                                       | `worker-integration` uses a fixed `sleep 3` + `kill -0 "$WORKER_PID"` check after starting `hive-worker` before running `workflow.integration.test.ts` (which itself polls up to 20s for workflow completion).                                                                                                                                                                                                                                                                                                                                                             |

### Reproduction Steps for Defects

1. **Unbounded rate-limit bucket map (Medium)**:
   - Send `POST /api/v1/auth/login` from distinct client IPs (or register distinct users and call `/context/answer`) over >60s.
   - Observe `appStores.get(app).size` in `apps/hive-api/src/plugins/rate-limit.ts` increases monotonically and never shrinks after `windowMs` elapses.
2. **Account deletion cascades shared project work items / plans (Medium)**:
   - User A creates an org + project, invites User B (`member`), creates a `context_plans` row and a `work_items` row in that shared project, then calls `DELETE /api/v1/me`.
   - The `project` row remains, but User A's `context_plans` and `work_items` rows in that project are cascade-deleted by Postgres (`onDelete: 'cascade'`).
3. **Proxy IP collapsing on `register` / `login` (Low)**:
   - Deploy `hive-api` behind a reverse proxy setting `X-Forwarded-For` without enabling `trustProxy` in `buildApp`.
   - 11 different users registering within 60s from behind the same proxy hit `429 RATE_LIMITED` on the 11th registration.

### Detailed Verification Checklist

1. **Approval lifecycle (`apps/hive-api/src/services/context-draft.ts`, `packages/domain/src/context-draft.ts`)**:
   - Concurrent claims: `UPDATE action_approvals SET used_at = $claimedAt WHERE id = $id AND used_at IS NULL AND revoked_at IS NULL AND expires_at > $claimedAt RETURNING *` ensures exactly one winner; losers receive `409 CONFLICT`.
   - Revocation vs. consumption: `revokeProjectDraftApproval` uses `WHERE id = $id AND used_at IS NULL AND revoked_at IS NULL RETURNING *`; mutually exclusive with `writeDraftForApproval`.
   - Clock consistency: Both `approvalUsability` and the conditional `UPDATE` use `new Date()` in the API process.
   - Draft status: `actionDrafts` is only updated to `status: 'written'` after the body is computed and written; `pending` rows cannot report `written`.
2. **Rate limiter (`apps/hive-api/src/plugins/rate-limit.ts`)**:
   - Auth/limit ordering: Authenticated routes use `[requireUserAuth, <limiter>]`, so `request.authUser.id` is verified via bearer token before keying and cannot be spoofed.
   - Route coverage: Covers `context/query`, `context/assemble`, `context/answer`, `context/plan`, `plans/:planId/drafts` (project and workspace), `auth/register`, and `auth/login`.
   - `Retry-After`: `Math.max(1, Math.ceil((bucket.resetAt - now) / 1000))` is set in both the `retry-after` header and `retryAfterSeconds` JSON field.
3. **Dependency paths (`packages/domain/src/dependencies.ts`)**:
   - Verified `isSafeRelativePath` rejects `../secret`, `foo/../../other`, `/etc/passwd`, `\\share`, `C:\foo`, `a//b.ts`, `./local.ts`, and `\0`.
4. **Account export and deletion (`apps/hive-api/src/services/auth-service.ts`, `apps/hive-api/src/routes/identity.ts`)**:
   - Both `GET /api/v1/me/export` and `DELETE /api/v1/me` require `requireUserAuth` and scope strictly to `request.authUser!.id`.
   - `deleteUserAccount` deletes `userApiTokens`, `organizationMemberships`, `projectMemberships`, logs `user.deleted`, and deletes the `users` row; `loginUser` and `resolveUserFromBearer` return `401` afterward, and `exportUserAccount` omits `passwordHash` and `userApiTokens`.
5. **Database and CI (`0010_peaceful_ultimates.sql`, `_journal.json`, `.github/workflows/ci.yml`)**:
   - Migration `0010_peaceful_ultimates.sql` (`ALTER TABLE "action_approvals" ADD COLUMN "revoked_at" timestamp with time zone;`) matches `packages/database/src/schema.ts` and `_journal.json` (`idx: 10`).
   - `.github/workflows/ci.yml` adds a separate `worker-integration` job provisioning `postgres:16-alpine` + `temporal-postgresql` + `temporal`, building `@hive/hive-api` and `@hive/hive-worker`, running `pnpm db:migrate`, starting `hive-worker`, and executing `src/workflow.integration.test.ts`.

### Required Remediation

1. **Before or during beta**: Add periodic/lazy pruning (or an LRU cap, e.g., max 10,000 keys) in `apps/hive-api/src/plugins/rate-limit.ts` so expired buckets are evicted, and document the single-process rate-limit scope and `trustProxy` requirement in `docs/development/local-setup.md`.
2. **Before or during beta**: Decide whether `work_items`, `context_plans`, and `project_invitations` in shared projects should use `ON DELETE SET NULL` (making `createdByUserId` / `ownerUserId` / `invitedByUserId` nullable) instead of `ON DELETE CASCADE` on `users.id`, and wrap `deleteUserAccount` (and `writeDraftForApproval`) in `db.transaction(...)`.

### Remaining Risks & Missing Tests

- **Local integration tests not run**: Postgres and Temporal integration tests (`HIVE_INTEGRATION=1`) could not be executed locally because Docker/Colima was unavailable.
- **Missing tests**:
  - Approval 15-minute expiry (`APPROVAL_TTL_MS`) integration test against Postgres.
  - Non-requester `403` on `POST .../approvals/:approvalId/revoke` and `409` when revoking an already-used approval.
  - Rate-limiter expired bucket cleanup / `trustProxy` behavior.
  - Account deletion preserving shared `work_items` / `context_plans` (if changed to `SET NULL`).

### Exact CI Verification Required Before Merge

All five CI lanes in `.github/workflows/ci.yml` must pass on `feat/phase-9-beta-hardening` (making `CI` / `result` green):

1. `preflight`: `pnpm lint` and `pnpm format:check`
2. `typecheck + build`: `pnpm typecheck` and `pnpm build`
3. `unit tests`: `pnpm test`
4. `integration`: `pnpm db:migrate`, `pnpm --filter @hive/database test`, and `pnpm --filter @hive/hive-api exec vitest run --exclude src/workflow.integration.test.ts` (with `HIVE_INTEGRATION=1` against Postgres, covering `context-plan.integration.test.ts`, `dependencies.integration.test.ts`, `hardening.integration.test.ts`, and `account.integration.test.ts`)
5. `worker integration`: `pnpm --filter @hive/hive-api exec vitest run src/workflow.integration.test.ts` (with `HIVE_INTEGRATION=1`, Postgres, Temporal, and `@hive/hive-worker` running)

---

### Pre-Beta Targeted Remediation (2026-12-17)

The following remediations were implemented on `feat/phase-9-beta-hardening` in response to the review above:

1. **P0/P1 — Account deletion & shared artifact preservation**:
   - Updated `packages/database/src/schema.ts` and generated migration `packages/database/drizzle/0011_messy_lord_tyger.sql` so `context_plans.created_by_user_id`, `action_approvals.requested_by_user_id`, `project_invitations.invited_by_user_id`, `work_items.owner_user_id`, and `work_items.created_by_user_id` use `ON DELETE SET NULL` instead of `ON DELETE CASCADE`, preserving shared project plans, drafts/approvals, invitations, and work items.
   - Updated `packages/contracts/src/team.ts` (`WorkItemSchema.ownerUserId` nullable) and `apps/eye-web/src/components/identity-console.tsx`.
   - Wrapped `deleteUserAccount` (`apps/hive-api/src/services/auth-service.ts`) in `db.transaction(...)`: revokes unused `action_approvals` for the deleted user, reassigns owned `work_items` to another active org owner/admin (or `null` when none exists), deletes `user_api_tokens` / `organization_memberships` / `project_memberships`, writes `user.deleted` audit event, and deletes the `users` row.
   - Added shared work-item preservation assertions to `apps/hive-api/src/account.integration.test.ts` and transaction rollback unit test in `apps/hive-api/src/services/context-draft.test.ts` / `apps/hive-api/src/services/auth-service.test.ts`.
2. **P2 — Rate-limit memory bounds**:
   - Updated `apps/hive-api/src/plugins/rate-limit.ts` (`DEFAULT_MAX_RATE_LIMIT_BUCKETS = 10_000`) to prune expired buckets when full and fail closed (`429`) if all slots are held by active buckets, preventing both unbounded memory growth and eviction-based bypass.
   - Added unit tests in `apps/hive-api/src/plugins/rate-limit.test.ts` covering high-cardinality identities, active-bucket retention, and expired-bucket reclamation.
3. **P2 — Transactional approval claim & workspace revocation**:
   - Wrapped `writeDraftForApproval` (`apps/hive-api/src/services/context-draft.ts`) approval claim + `action_drafts` write + audit event in `db.transaction(...)` so a crash before `written` rolls back the `used_at` claim cleanly without leaving orphaned `pending` drafts or permitting replay.
   - Added `revokeWorkspaceDraftApproval` (`apps/hive-api/src/services/context-draft.ts`) and `POST /api/v1/workspaces/:workspaceId/plans/:planId/approvals/:approvalId/revoke` (`apps/hive-api/src/routes/context-draft.ts`), sharing `revokeApprovalForScope`.
   - Added rollback unit test in `apps/hive-api/src/services/context-draft.test.ts`.
4. **P3 — Reverse proxy handling & rate-limit documentation**:
   - Added `HIVE_TRUST_PROXY_CIDRS` to `ApiConfigSchema` (`packages/config/src/env.ts`) and configured `trustProxy` in `buildApp` (`apps/hive-api/src/app.ts`) to default to `false` and trust only an explicit CIDR/IP allowlist when set.
   - Documented in-process multi-replica rate-limit behavior and `HIVE_TRUST_PROXY_CIDRS` in `docs/development/local-setup.md`.
5. **P3 — Dependency path normalization**:
   - Hardened `isSafeRelativePath` (`packages/domain/src/dependencies.ts`) to reject non-NFC Unicode strings, control characters, backslashes, Windows drive prefixes, and single/double percent-encoded traversal/separators (`%2e`, `%2f`, `%5c`, `%25...`).
   - Added unit tests in `packages/domain/src/dependencies.test.ts`.

**Updated Merge Recommendation**: Ready for CI verification of all five lanes (`preflight`, `typecheck + build`, `unit tests`, `integration`, `worker integration`) on `feat/phase-9-beta-hardening` before merging.
