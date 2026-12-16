# Launch security notes

Hive's stable line is `main`. This note describes the authorization boundaries of the first open-core release. It is not a full threat model.

## What this release does

- A person authenticates, then works inside an organization, project, and workspace.
- A connector publishes context only after an explicit preview and approval.
- Project discovery uses share eligibility, including sticky removal.
- Evidence query and context assembly re-check access on every request.
- A cited answer is produced only from items that assembly already included.

## Evidence references are not capabilities

`contextItemId` and `shareId` identify a row. They do not grant access. Every query, assembly, and answer loads the row again through the existing project-share or workspace getter and applies the current membership and lifecycle checks.

A stolen identifier from another organization does not assemble or answer that organization's content.

## Answers stay inside the pack

The answer route does not search the database on its own. It calls the same assembly service used by `context/assemble`, then speaks only about included items.

- A supported claim must name an included item, and its text must appear in that item.
- A claim that names any other id is dropped.
- Text that does not appear in the included item is not returned as a supported claim.
- An empty pack returns an uncertain result and does not invent an answer.
- With no model configured, the answer is an excerpt from the pack, marked `no_model_configured`.

The optional model call, when configured, receives only the question and the included pack items. Its free-form text is not returned. Only claims that survive the pack check are shown.

## Accepted limitation: project removal is not workspace revocation

Sticky removal hides an item from project discovery, project assembly, and project answers. It does not, by itself, revoke workspace-local reads. An organization member who can access the workspace can still assemble that active item through the workspace-local route. That is the current organization-membership workspace policy. Do not treat project-share removal as a revoke of workspace-local access.

## Logging

Question text, answer text, claims, pack bodies, and evidence payloads are redaction keys. Do not log raw context or identifier-bearing evidence as diagnostic detail.

## Product blueprint

The broader product direction is in `docs/product/hive-eye-detailed-development-blueprint.html`. Agents, unattended execution, and a separate graph database are outside this release.
