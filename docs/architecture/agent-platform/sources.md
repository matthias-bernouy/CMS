# Instance agent Sources

The official [Sources bootstrap](../sources.md) includes four execution Sources.
The SDK feature inventory supplies the implementations. Public Source releases
carry the definitions and documentation. Private host projections continue to
use the signed Gateway, exact API digests and installation authority.

| Source | Version | Capabilities | Scope |
| --- | --- | ---: | --- |
| `ulvia/agents` | 2.3.0 | 22 | Private conversations, runs, workspace controls, evidence and feedback |
| `ulvia/llm` | 1.1.1 | 5 | Inference requests and temporary media |
| `ulvia/sandbox` | 1.2.0 | 16 | JavaScript execution, workspaces, transfers and recovery |
| `ulvia/agents.operator` | 1.1.1 | 5 | Cluster operator diagnostics |

Source artifacts are generated under `packages/runtimes/ulvia-cli/dist/bootstrap/sources/`.
Look up documentation using the installed Source identity and the ordinary
Installations documentation capabilities. The `ulvia/cms.authoring` 2.2.1
guide extends the 2.2.0 collection example with theme styles, editable headings
and layout slots while keeping the mandatory initial and presentation documents.

Fresh ordinary instances select the first three together when the host has an
explicit execution profile (`ULVIA_EXECUTION_PROFILE_FILE`). Control, TLS and routing plans exclude them.
The cluster runtime alone selects operator diagnostics alongside cluster logs.
Diagnostics access also requires its dedicated authorization. The existence of
published Sources does not provision a model, allocate resources or activate an
existing instance. Reviewed upgrades retain enabled families and resolve mandatory
requirements. The installation plan must pair each API with its exact Source pin.

The Studio at `/.cms/agents` discovers the selected agent through the same
capability catalogue as other clients. Delegation starts only at the two run
commands. The host checks the actor and selected installation again during
execution. Browser automation runs inside the
[Linux workspace](../../development/agent-linux-workspace.md).
Neither `ulvia/browser` nor `ulvia/cms.agents` is a published execution Source.

Use the generated documentation from each selected Source for current wire
schemas. The [design dossier](README.md) records the broader original proposal.
See [diagnostics](../../development/agent-diagnostics.md) for private evidence
and the boundaries of operator access.
