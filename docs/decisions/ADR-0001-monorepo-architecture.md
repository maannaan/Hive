# ADR-0001: Monorepo architecture

## Status

Accepted (Milestone 0)

## Context

Hive needs independently runnable applications (API, worker, Eye) with shared types and contracts, while remaining simple enough for a small founding team.

## Decision

Use a **pnpm + Turborepo modular monolith**:

- One repository
- Multiple apps with clear process boundaries
- Shared packages for domain, contracts, database, config, observability
- API-first communication between Eye and Hive

## Consequences

### Positive

- Shared TypeScript types and Zod contracts without publishing packages
- Atomic cross-app changes
- Simple local developer experience

### Tradeoffs

- Requires discipline around dependency direction
- Build graph coordination via Turbo
- Not a microservice mesh; process separation is intentional but limited

## Alternatives considered

- Separate repositories per app — rejected as premature for foundation velocity
- Full microservice decomposition — rejected for Milestone 0 complexity
