# ADR-0002: Durable workflow engine (Temporal)

## Status

Accepted (Milestone 0)

## Context

Hive must coordinate multi-step and long-running tasks. Durable task state must not depend on in-memory Node process state. AI planning and unrestricted tool execution are explicitly out of scope for Milestone 0, but the execution substrate must be ready.

## Decision

Use **Temporal** with:

- `hive-api` as the workflow client (start/query)
- `hive-worker` as a separate worker process
- Deterministic workflow code; I/O inside activities
- Application task rows in PostgreSQL that reference Temporal workflow IDs

Demo workflow: `demoTaskWorkflow` + `completeDemoTask` activity.

## Consequences

### Positive

- Durable execution and retries without custom orchestration machinery
- Clear separation between API request lifetime and workflow lifetime
- Local Docker `auto-setup` is sufficient for development

### Tradeoffs

- Additional operational dependency (Temporal + its Postgres)
- Worker/API dual-process local workflow
- Learning curve for deterministic workflow constraints

## Alternatives considered

- In-process job queues / BullMQ — weaker durability story for long-running orchestration
- Custom state machine only in Postgres — reinventing timers, retries, and recovery
- Kubernetes Jobs — premature infrastructure for Milestone 0
