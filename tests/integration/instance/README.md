# Instance integration tests

This suite exercises the real Edge and Provider images, including a Repository CMS instance, with MongoDB
and a Chromium client. It covers session login and PAT authentication, collection publication and
installation, independent Page creation/replacement from examples, content and files, Provider approval and pairing, log isolation,
account ownership, persistence and revocation.

The directory contains test harnesses. Image builds remain in
[`infra/images`](../../../infra/images/build.ts); the SDK uses the same admitted HTTP APIs.

The main Docker fixture starts a Provider that bootstraps empty Control, then one
shared Edge. Control, Registry, the primary site and a neighbouring site use
distinct localhost hostnames on one mapped port. Control selects the isolated
Registry and explicitly remains empty. Direct operator provisioning is retained
only to obtain private test credentials for scoped Provider trace/log assertions;
Control's admitted Hosting API assigns their domains. Edge receives only its
routing machine secret. Registry activation and collection/source publication
remain explicit test setup. The test collection includes its editable source
snapshot and uses the ordinary admitted build workflow.

## Run

Run from the workspace root with Bun dependencies, Docker and the Playwright
Chromium browser available. Build a matching set of local images, or use an
already built exact tag:

```sh
bun run infra/images/build.ts build --version 0.1.0-integration all

ULVIA_INSTANCE_EDGE_DOCKER_IMAGE=docker.io/cyaxis/ulvia-edge:0.1.0-integration \
ULVIA_INSTANCE_PROVIDER_DOCKER_IMAGE=docker.io/cyaxis/ulvia-provider:0.1.0-integration \
bun test ./tests/integration/instance
```

Without both image variables, normal `bun test` and `bun run verify` discover
the integration case and skip it. The suite creates its own loopback ports,
credentials, containers and network, uses only a local Repository, and removes
its own resources on completion.

The Repository-specific image lifecycle tests remain in
[`tests/images/repository`](../../images/repository).
They can run alongside this suite. Native capability assertions use the selected
catalogue and required identities rather than an obsolete fixed tool count.
An ordinary skipped run proves no real-image behavior. The CLI Edge smoke journey
exercised by `bun run verify` is a separate integration check.

See [Agent access](../../../docs/architecture/agent-access.md) and
[Provider connections](../../../docs/providers/connections.md) for the runtime
protocols verified here.

## Upgrade regression

Supply `ULVIA_UPGRADE_BASELINE_PROVIDER_IMAGE` with a compatible baseline image,
alongside the candidate Provider and Edge variables above. The upgrade case
publishes current releases into its isolated local Repository, explicitly creates
its test Pages and installs its test collection, then replaces the Provider image.
It keeps the same shared Edge, approved selections and exact release pins. Image
replacement does not request an implicit system or collection upgrade. The
baseline must support the same fresh shared-hosting state format.
It checks exact Page content, the existing PAT authorization, log queries and a
subsequent restart. No test publishes to or reads from the public Repository.

## Delivery work budgets

`bun run tests/performance/delivery/run.ts` builds matching candidate images and runs
`performance.docker.test.ts` explicitly. The full `bun run perf` command also runs it;
`verify` checks its harness without running the timed campaign.
The ordinary suite skips this case unless
`ULVIA_RUN_DELIVERY_PERFORMANCE=1`; the explicit runner refuses missing partial
image sets. See [guardrails](../../../docs/development/guardrails.md) for
instrumentation, budgets, timing interpretation and cache freshness limits.

`freshness.docker.test.ts` separately exercises warmed anonymous Pages across
collection installation/configuration, reviewed selection-grant changes and
Files mutations. Its helpers also run in the delivery performance journey.
Files assertions use supported image references and fresh origin reads, not an
undeclared SVG binding or browser-cache revocation.

## Native documentation journey

The opt-in native journey uses a local `mongod`, separate Provider and Edge
processes with distinct local domains on one shared listener, an isolated
filesystem Repository HTTP process, and a Chromium
browser. It publishes the generated bootstrap with a shared CMS PAT into a private
Repository, uses temporary loopback ports and removes its files and processes.
The test manifest authorizes only its temporary Provider origin. It does not
replace the real CMS Repository or Docker acceptance journeys.

```sh
ULVIA_RUN_DOCUMENTATION_NATIVE=1 \
ULVIA_DOCUMENTATION_CHROMIUM="/absolute/path/to/chromium" \
ULVIA_DOCUMENTATION_MODEL_CACHE="/absolute/path/to/populated/model-cache" \
bun test ./tests/integration/instance/documentation
```

The Chromium and model-cache variables are optional: omitted Chromium uses
Playwright's installed browser; omitted model cache permits a first-use model
download. `ULVIA_DOCUMENTATION_MONGOD` may select an explicit mongod executable.

The journey reads linked documentation through the native SDK/PAT boundary,
checks capability pagination, rejects stale and foreign-scope input, creates and
verifies a Page, rejects a stale revision, publishes and inspects its rendered
heading and overflow at 375 and 1280 pixels, uploads/downloads a file, restarts
the Provider and verifies persistence, then revokes access. Docker's main
instance journey runs the same documentation/Page checks.

The [extended native scenarios](documentation/README.md) also exercise collection
publication and upgrades, asynchronous operation errors and replay, concurrent
authors, separate-instance isolation and revocation among multiple connections.
These are scripted protocol journeys; they do not evaluate an autonomous agent's
ability to invent sources or follow the documentation without prompting.
