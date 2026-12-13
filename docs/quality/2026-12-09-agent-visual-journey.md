# Instance agent visual journey — 2026-12-09

Status: validated local development milestone. Not a published distribution or
production readiness decision. The open-model connection is explicitly deferred
by the user; tests retain the `codex-development` adapter.

## Result

The agent discovered the installed SDK, inspected the actual desktop/mobile
reference, prepared reusable components, read its PNG previews and revised the
heading styles. The exact candidate, initially prepared privately, is:

| Field | Value |
| --- | --- |
| Instance origin | `http://agent-visual.localhost:18800` |
| Provider / Authoring | `2.4.1` / `2.0.1` |
| Collection | `courtside-lab/first-view@0.1.0` |
| Preparation | `891ce1f9-fb4e-433d-9be2-6742c82fe0c2` |
| Release digest | `sha256:1f64379c9d1b72dfd50c3a9297074ecd2fb60eadde8c478136758506e271e2cc` |
| Views | 1440 × 900 and 390 × 844 |
| PNG sizes | 94,598 and 48,012 bytes |
| Run | 20 decisions, 19 executions, 8 image attachments |
| Tokens | 781,404 input; 9,239 output |
| Observed event span | 342.379 seconds; one development run, not a benchmark |

The three components cover the header, hero and benefits strip. Independent
inspection found differences in typography, wrapping, button styling, logo,
icons and spacing. This proves an executable preparation/review loop, not visual
parity or reproduction of every page. The original source website was read only.

## Authority and state

The browser journey intercepted the submitted run before dispatch and required
exactly nine grants. The independent review checked the actual persisted grants:
six Authoring preparation/source/namespace operations, the installed-collection
list and the two Content capture operations. The initial agent run had no
publication, installation, upgrade, Page mutation or active-theme grant.

Ordinary authenticated reads after restarting the native Provider found the same
private preparation, zero Pages and zero installed collections. Recapturing both
examples yielded identical PNG bytes and digests. Preparations still have their
normal expiry; this is not indefinite storage. The existing `agent-ready`
fixture retains its earlier approved system selection.

The post-run audit found zero active Sandbox, Browser, LLM, vCPU, memory and
media-byte reservations; 186 succeeded and two known pre-dispatch failed jobs,
with no queued, running or uncertain jobs. Direct machine-contract calls from an
ordinary administrator were refused. Media ownership/immutability/revocation,
instance isolation and retained compute ownership have separate focused tests.

## Explicitly approved local installation

The user subsequently approved publication and installation of this exact
candidate only on `agent-visual`. A normal authenticated administrator workflow
rechecked the current namespace account, local Registry identity, preparation,
rendering and empty installation revision zero before submitting either command.
The reviewed publication key and inputs were retained in a private journal;
automatic command replay and commands outside the two-step plan were refused.

The durable publication operation succeeded. A source read independently matched
both the release digest and the reviewed source digest
`sha256:ba295f86f8782e11793b853e914dcdc1856f9201b02945d98a63a6efc354bc1d`.
Only then was the release installed. Independent reads confirmed one installed
collection, three Blocs and four examples. There are still zero Pages, and the
active theme and site settings match their pre-application state. No request
targeted `agent-ready`.

Installed-example captures at 1440/390 px have identical PNG bytes and digests
to the reviewed private previews. The final execution audit remains healthy.
Evidence: `site-approved-apply.log`, `site-installed-captures.log` and
`site-approved-audit.log` under the private validation directory, plus
`approved-application.json` and `installed-captures.json` under the visual fixture.
This approval did not grant the model general publication rights or authorize
future releases, Page creation, theme activation or a CMS distribution release.

## Changes established by the journey

- Browser `1.1.0` reads owned PNGs; LLM `1.1.0` accepts immutable owner-private
  PNG media. The host transfers bytes through admitted contracts, with four
  retained image references and a 4 MiB limit per PNG.
- Cached compositions share physical compute ownership per instance. Jobs reach
  the creating managed backend, preserving its lifetime and settlement. Unknown
  stops retain the owner and reservation.
- Context compaction preserves operation identity and the complete latest result.
  Older evidence carries archive markers and original digests; full execution
  results remain in encrypted jobs. Compaction never replays mutations.
- A missing Theme source format caused earlier documentation loops. Authoring
  `2.0.1` supplies an extension compiled by a test. Old admitted bytes remain
  retained. The local system upgrade checked that all capability definitions and
  delegation permissions remained identical.
- The agent's final answer incorrectly called a temporary workspace file retained.
  The subsequent decision/review prompts explicitly describe terminal workspace
  deletion. That prompt correction has no second paid design-run measurement.

## Verification

The final complete invocation used the source-frozen workspace and exited zero:

```sh
PATH="$PWD/artifacts/agent-lab/validation/tls-network:$PATH" bun run verify
```

All ten static stages passed. General tests recorded 5,059 passes, 177 skips and
zero failures. Explicitly enabled/native stages added 90 passes, including
capture, Mongo, host locking, monitoring, real upgrade/crash/rollback/restart,
accounts, Forms, publication, two Edges and fresh/restart TLS. These counts do not
convert skipped optional performance measurements into coverage.

The TLS wrapper only handles temporary `ulvia-acme-*` internal-network creation,
selecting unused CIDRs on this host. It preserves all TLS assertions and leaves
the daemon configuration and other networks unchanged. The final candidate was
`docker.io/cyaxis/ulvia-provider:0.1.0-verify-946f00bd-983b-4676-b6ba-97f7540a7f45`.
This is not a versioned release receipt or permission to deploy.

An earlier invocation was interrupted after a stale performance-inventory test
expected 19 rather than 22 capabilities. Its corrected focused test passed, and
the final complete invocation above supersedes that interrupted attempt.

Private logs, proof JSON and PNGs remain under `artifacts/agent-lab/validation`
and `artifacts/agent-system/visual`. They are ignored by Git. The visual candidate
was published and installed only on the explicitly approved local fixture. No
source commit, push or production deployment was made. This application used the
previously verified executable sources; subsequent repository edits only update
this evidence and the development guide.

Several cohesive orchestration/state-machine files remain above 180 lines,
including the Agent coordinator, durable jobs, task loop and runtime composition.
They were retained to keep ownership/CAS/cleanup transitions readable; there are
no blocking directory-fanout findings.

## Remaining production gates

Automatic idle snapshot/restore, durable snapshot-key recovery, cross-run working
state, bounded retention/purge and operator reconciliation still need integrated
workflows. Hosting allocation administration is not mounted. Production model
pricing and hard monetary bounds remain unvalidated; the user deferred connecting
an open model. Deployment-host isolation certification and measured execution
performance remain separate gates. The complete planned inventory is larger than
the 22 currently mounted execution capabilities.
