# Agent development and validation

The installed Sources and execution scope are described in
[Instance agent Sources](../architecture/agent-platform/sources.md).
[Linux workspaces](agent-linux-workspace.md) describes the guest and network boundary.

## Infrastructure

[Sandbox tooling](../../infra/sandbox/README.md) contains the retained image builders,
pinned Firecracker assets, JavaScript guest, worker provisioning and service template.
The operator supplies the execution profile and resource allocations. These tools
do not launch a CMS, create test accounts or alter an existing instance.

The agent implementation stays in the Agents, LLM and Sandbox features, the runtime's
execution composition and the generic Sandbox worker. Browser automation runs
inside the workstation image. The CMS Studio is served by the Edge.

## Maintained tests

[Agent integration tests](../../tests/integration/agents/README.md) use the actual
Studio assets with intercepted API calls. They check archive escaping, draft
isolation, delayed navigation and single submission. The scenario runs in
`bun run verify` with Chromium.

[Sandbox integration tests](../../tests/integration/sandbox/README.md) cover
encrypted snapshot isolation and restoration, image ownership, pinned executable
extraction and atomic Mongo quota reservations. Quota tests create and remove
their own Mongo container. Native snapshot acceptance requires KVM and Docker;
it is an explicit opt-in test and skipped by the ordinary verification command.

Package tests retain authority refusals, cross-instance isolation, authorization
revocation, recovery, cancellation, private diagnostic persistence, resource
accounting and worker lifecycle coverage. See the owning package test directories.

## Retired laboratory

The old standalone agent loop, UI and dedicated Browser image were removed.
Scripts tied to the historical `agent-visual` instance were removed with their
one-off provisioning and upgrade procedures. The current CLI and public Source
flows own installation. Historical reports remain under `docs/quality/`.
Existing laboratory databases, keys, immutable images and conversations under
ignored `artifacts/` directories are separate from this source cleanup.
