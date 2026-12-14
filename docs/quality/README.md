# Retained evidence

[Agent laboratory cleanup — 2026-12-14](2026-12-14-agent-lab-cleanup.md) records the retained sandbox tooling and integration evidence.

The [agent laboratory](2026-12-08-agent-laboratory.md) and [native application report](2026-12-10-agent-platform-application.md) record retired test tooling. Current commands are in [agent development](../development/agent-platform.md).

Current guides live in [Development](../development/README.md) and
[Architecture](../architecture/README.md). [UI contracts](../development/ui-contracts.md)
documents the maintained scanner. This folder keeps selected decisions and
evidence still referenced by active release, incident or benchmark work.

## Retained reports

- [Native Workflows runtime checkpoint — 2026-12-13](2026-12-13-native-workflows.md).

- [Native Source administration checkpoint — 2026-12-13](2026-12-13-source-installations.md).

- [Bloc presentations and Sources integration — 2026-12-12](2026-12-12-presentations-sources-integration.md).
- [Unified Sources implementation and review fixes — 2026-12-12](2026-12-11-unified-sources.md).
- [Bloc presentations: provisional integration review — 2026-12-12](2026-12-12-bloc-presentations-integration-review.md).
- [Collection lifecycle implementation and validation — 2026-12-11](2026-12-11-collection-lifecycle.md).
- [Site compositions and catalogue visibility: implementation — 2026-12-10](2026-12-10-slots-catalogue-implementation.md).
- [Site compositions, catalogue visibility and preparation quotas — 2026-12-10](2026-12-10-slots-catalogue-investigation.md).
- [Release 1.0.27 qualification — 2026-12-08](2026-12-08-release-1.0.27-validation.md).
- [SDK economy and context validation — 2026-12-07](2026-12-07-sdk-economy-validation.md).
- [Repository availability: complete incident build replay](2026-12-07-repository-full-build-replay.md).
- [Repository availability: server evidence and reproduction — 2026-12-07](2026-12-07-repository-availability-root-cause.md).
- [Repository availability: implementation and validation](2026-12-07-repository-availability-implementation.md).
- [Ulvia MCP retirement — 2026-12-07](2026-12-07-mcp-removal.md).
- [Matched-panel MCP and SDK benchmark — 2026-12-07](2026-12-07-matched-panel-agent-benchmark.md).
- [Repository availability investigation — 2026-12-06](2026-12-06-repository-availability-investigation.md).
- [Collection publication diagnostics — 2026-11-27](2026-11-27-collection-publication-diagnostics.md).

Dates, counts, failures and command names in these reports apply only to their
recorded revisions. An old successful run does not qualify a new build or deploy
an instance. Raw measurement artifacts are generally private/ignored local data.

## Historical records

Completed intermediate reviews, superseded experiments and temporary task logs
are kept in Git rather than copied into the maintained documentation. Their full
original evidence is present at this immutable repository revision:

`e2bd829fe777593777d0bee31add5908c5a6f8b6`.

From the workspace root, list the records and retrieve one exact file:

```sh
git ls-tree -r --name-only e2bd829fe777593777d0bee31add5908c5a6f8b6 -- docs/quality docs/development
git show e2bd829fe777593777d0bee31add5908c5a6f8b6:docs/development/performance-resumption-2026-11-17.md
```

Replace the path after the colon to inspect another record. The example is a
historical work log, including its original cohort IDs, source hashes and seals;
its temporary permissions/next steps do not apply to a current task.

| Archived subject | Current reference |
| --- | --- |
| Shared-hosting and CLI validation, deployment crashes and release phases | [Deployment](../development/deployment-lifecycle.md), [publication](../development/publication.md) |
| Initialization experiments and performance work logs | [Performance harness](../../tests/performance/README.md), [Page performance](../development/page-performance.md) |
| Capture sandbox, integration and rendering review | [Visual capture runtime](../development/visual-captures.md) |
| Templates storage/rendering and account integration | [Email templates](../architecture/email-templates.md) |
| Events, Workflows, Forms and initiator reviews | [Events/Workflows](../architecture/events-workflows.md), [Forms](../development/forms.md) |
| Logging and maintainability reviews | [Runtime logs](../development/runtime-logs.md), [package map](../architecture/packages.md) |
| Early HTTP/agent experiments and SDK fixes | [Agent access](../architecture/agent-access.md), retained benchmark/context reports above |
