# Native instance agents

The Edge serves `/.cms/agents` and the installed Agents Source owns private
conversations, runs, workspace controls and diagnostic exports.
Authentication uses the selected Access Source and ordinary Gateway calls.

The operator configures a model, execution profile, sandbox worker nodes and
per-instance allocation before enabling execution. Credentials stay in the host.
The Studio discovers the selected Source through the same capability catalogue
as other SDK clients. It has no separate privileged chat API.

See [agent development](agent-platform.md) for current tooling and tests,
[agent Sources](../architecture/agent-platform/sources.md) for installation scope
and [diagnostics](agent-diagnostics.md) for retained evidence.
The [dated application report](../quality/2026-12-10-agent-platform-application.md)
records the retired laboratory. Its startup and instance-specific commands are historical.
