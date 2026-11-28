# Integration tests

Primary API↔Temporal workflow integration tests live in
`apps/hive-api/src/workflow.integration.test.ts` so they can resolve workspace
packages through the app package graph.

Run with local infrastructure up and a worker running:

```bash
pnpm infra:up
pnpm db:migrate
pnpm --filter @hive/hive-worker start
HIVE_INTEGRATION=1 pnpm --filter @hive/hive-api test
```
