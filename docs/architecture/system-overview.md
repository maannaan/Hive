# System overview

Hive separates **intelligence**, **orchestration**, **execution**, **policy**, and **user interface** concerns.

## Runtime components

```mermaid
flowchart LR
  Eye[eye-web] -->|HTTP contracts| Api[hive-api]
  Api --> Pg[(PostgreSQL)]
  Api --> Temporal[Temporal]
  Worker[hive-worker] --> Temporal
  Worker --> Activities[Deterministic activities]
```

- **eye-web** presents status and placeholders. It talks only to Hive over HTTP using `@hive/contracts`.
- **hive-api** validates requests, persists task records, starts/queries Temporal workflows, and exposes health/readiness.
- **hive-worker** registers workflows/activities and executes durable work outside the API process.
- **PostgreSQL** stores durable application state (orgs, projects, workspaces, tasks, task_events).
- **Temporal** stores durable workflow execution state independently of in-memory Node processes.

## Dependency direction

1. `domain` has no framework dependencies
2. `contracts` shared by API and Eye
3. `database` used by API (and future worker persistence helpers), never by Eye
4. Apps depend inward on packages; packages do not depend on apps

## Task persistence and workflow consistency

When a demo workflow starts:

1. API creates a `tasks` row with `status=queued` and `temporal_workflow_id`
2. API appends a `task_events` row
3. API starts Temporal workflow with the same workflow ID
4. On successful start, task moves to `running`
5. Status retrieval syncs Temporal completion/failure back into task status and events

Durable task state therefore does not depend on API process memory.
