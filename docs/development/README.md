# Development and validation

Run commands from the workspace root. `package.json` pins Bun 1.4.5. In a fresh
checkout or worktree, install the locked dependencies:

```bash
bun install --frozen-lockfile
```

For operator installation use [Install Ulvia](../installation/README.md). To give
an existing agent access to a site, use the [copy-and-paste SDK setup](../agents/README.md).
Package `AGENTS.md` files define local contracts and implementation invariants.

See [Instance agent Sources](../architecture/agent-platform/sources.md) for the execution profile, private conversations and operator diagnostics.

## Local CMS

The source CLI has no embedded default image version. Build a local candidate
or select an already available compatible stack version explicitly:

```bash
bun run build --version 0.1.0-shared-hosting
bun run ulvia -- configure --domain control.localhost --edges 1
bun run ulvia -- apply --version 0.1.0-shared-hosting
bun run ulvia -- status
```

This local candidate is for development; it is not a qualified publication.
The CLI uses one Compose project with Provider, MongoDB, Caddy and shared Edges.
Control is created automatically. Open the reported Control setup URL (by default
`http://control.localhost:5100/.cms/setup`) and read its protected initial
administrator file. Create logical sites through Control's Hosting capabilities.
Every instance begins without collections or Pages; an empty site's `/` returns 404.

Native setup chooses a custom Repository, the official Repository or an explicitly
enabled Registry on that instance. System provisioning uses bundled artifacts
offline. Site Repository settings and CLI publisher credentials are independent.
Tests must explicitly select their isolated Repository.

`configure` records desired settings; `apply` deploys them. `start` only reopens
existing containers from the last applied snapshot. `stop` retains persistent data.
Building workspace sources alone does not update a running image. Use
[deployment lifecycle](deployment-lifecycle.md) for state paths, upgrade planning,
maintenance, backups, rollback and interrupted-operation recovery.

See [collection lifecycle maintenance](collection-lifecycle.md) for Repository
archive retention, automatic purge and instance uninstallation controls.

## Checks and build

| Command | Purpose |
| --- | --- |
| `bun run ulvia -- <arguments>` | Prepare required outputs and run the source installation CLI. |
| `bun run format` | Apply Biome and configured safe/unsafe style fixes; inspect the diff. |
| `bun run check` | Static types, architecture, style, logging, dead-code and repository-shape diagnostics. |
| `bun run test [paths/options]` | Prepare outputs and run maintained tests or selected Bun tests. |
| `bun run verify` | Static checks, tests, real Mongo regressions, performance-plan/compatibility guards, browser and TLS journeys. |
| `bun run perf --list` | Validate and list exact measured scenario IDs without Docker. |
| `bun run perf [--scenario <id> ...] [--reference <run-id>]` | Run a measured campaign or exact subset, with budgets and optional compatible reference. |
| `bun run build [--version <version>]` | Build workspace outputs; a version also seals images, CLI, SDK/plugin and catalogue. |
| `bun run validate-upgrade --version <version>` | Qualify the exact distribution receipt through its reviewed native upgrade/recovery journey. |
| `bun run publish --version <version>` | Publish only the previously built and qualified distribution. |
| `bun run clean` | Clean generated package outputs and TypeScript build state. |
| `bun run content-storage -- <arguments>` | Explicit offline Content projection maintenance. |

`check --verbose` prints complete diagnostics; `--base <ref>` selects changed-file
review guidance. There is no individual-check selector. `test` accepts Bun paths
and options, for example `bun run test ./tests/operations`. Its discovery covers
packages, maintained integration tests and performance harness tests; plain
`bun test` can additionally discover historical artifact copies.

`verify` requires Docker Compose, npm, Chromium and local listeners. Missing
prerequisites fail. It builds one local Edge/Provider candidate pair from this
checkout and reuses it for browser and TLS acceptance. Native content regressions
use real MongoDB. The installed-CLI test serves locked bytes through a temporary
local npm registry. Nothing is published or deployed to a live site.

Measured performance is separate. `verify` validates scenario definitions and
compatibility evidence; it does not run the timed campaign. A full `perf` also
runs supplementary benchmarks and the Docker delivery budget journey; exact
scenario selections report coverage only for those IDs. Read the
[performance guide](../../tests/performance/README.md) and [guardrails](guardrails.md).

For code changes, capture `check` before editing and run `verify` before handoff
in the same task workspace. Fix introduced errors and review scoped advisories.
Documentation-only edits require whitespace and link checks; validate executable
examples when changed. Skipped opt-in tests do not establish native behavior.

## Implementation guides

- [Agent collection authoring](agent-authoring.md), [Bloc authoring](../blocs/README.md)
  and [collection examples](../blocs/examples.md).
- [SDK feature authoring](sdk-authoring.md), [SDK releases](sdk-releases.md),
  [SDK runtime artifacts](sdk-runtime.md),
  [resolved schemas](resolved-schemas.md) and [Provider HTTP](provider-http.md).
- [Forms](forms.md), [Event initiators](event-initiators.md) and
  [Content storage maintenance](content-storage.md).
- [Visual capture runtime](visual-captures.md).
- [Runtime logs](runtime-logs.md), [Control monitoring](control-monitoring.md)
  and [Provider key rotation](key-rotation.md).
- [Page performance and host diagnostics](page-performance.md),
  [Repository performance](repository-performance.md) and
  [Gateway control performance](gateway-control-performance.md).
- [Workspace tests](../../tests/README.md), [UI contracts](ui-contracts.md)
  and [commit convention](commits.md).

## Releases and evidence

Follow [phased publication](publication.md): verify, commit reviewed executable
sources, build the exact version, qualify that receipt, then publish. Each target
requires explicit predecessor/native-journey review in
`infra/releases/validation/policy.ts`; rebuilding invalidates its proof.
Contract versions remain independent of distribution versions. Publishing never
upgrades an installation; deployment is a separate operator action.

[Dated quality reports](../quality/README.md) preserve earlier validation and
measurement evidence. Old failure lists and test counts are not current status.
