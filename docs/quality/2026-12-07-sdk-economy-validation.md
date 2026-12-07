# SDK economy and context validation — 2026-12-07

Status: final `bun run verify` passed on 2026-12-07 at 00:30 UTC.
The controller completed all three steps and the service exited with status 0.

The direct HTTP SDK is a useful integration for Ulvia agents with JavaScript
execution. In the final ten-mission pair, GPT-6 Luna/medium completed every mission
with both integrations; SDK usage cost 62% fewer estimated credits, generated 17%
fewer output tokens and took 20% less cumulative time than the complete MCP arm.
These are measured local workloads, not guarantees for every task or model.

## Final paired results

Each arm ran reading, editing, creation, publication, eight-Page bulk editing,
25-item pagination and aggregation, selected-release documentation, concurrent
editing and an authorization refusal. The controller checked saved state and
reported results independently, including localized metadata, routes and revisions.

| Metric | Complete MCP | SDK experiment.3 |
| --- | ---: | ---: |
| Correct missions | 10/10 | 10/10 |
| Input tokens, including cached | 2,622,926 | 966,617 |
| Cached input tokens | 2,307,968 | 868,608 |
| Uncached input tokens | 314,958 | 98,009 |
| Output tokens | 10,509 | 8,680 |
| Estimated credits | 1.495750 | 0.570675 |
| Cumulative elapsed time | 308.9 s | 248.7 s |
| Median elapsed time | 28.3 s | 20.7 s |

An earlier complete ten-mission calibration also passed 10/10 with each arm and
measured a 53% SDK credit reduction. Its cumulative time improved 8%, while its
median was 6% slower. That earlier protocol used less extensive state-preservation
checks; it remains a separate observation. Each pair has one attempt per mission.

## Why the first pilot generated 63% more output

The historical Sol/high pilot generated 33,532 MCP output tokens versus 54,601 SDK
tokens on 27 commonly successful trials. SDK tool arguments included imports,
connection setup, loops and read-back code. Of its 478 observed Gateway requests,
251 requested discovery/schema metadata. Its initial `call()` discovered before
every invocation, and the short workloads did not amortize bootstrap overhead.
Most direct-MCP input was cached; serialized catalogue size therefore did not
predict task cost. See the [historical diagnostic](2026-12-06-agent-integration-benchmark.md#follow-up-diagnostic-avoidable-prototype-overhead).

Writing code can reduce round trips and keep bulk data out of model context, but
that code itself consumes output tokens. The final same-model pair reported here measures
the compact workflow; it does not compare the old Sol/high totals with Luna totals.

## What changed

- `@cyaxis/ulvia-sdk` provides generic HTTP discovery, invocation and a thin CLI.
  The installed Node `connect()` helper reuses the CLI's private connection.
- `search()` returns five compact matches, with at most 240 description characters
  per match. `help()` returns the chosen input signature; `describe()` retains
  the complete definition. Search ranking prioritizes capability identities.
- `call()` coalesces and reuses private schema plans within one client: 32 entries,
  256 KiB serialized budget, 16 pending loads, 60-second lifetime. Credential
  changes separate plans; failures clear them. Invocation authority stays fresh.
- The package skill is self-contained; README loading is conditional. Pagination,
  filtering and aggregation remain in code, with focused output to the model.
- Node packaging shares the root SDK client/error classes. A standalone installed
  consumer verifies class identity and refusal after connection replacement/logout.

The SDK starts no execution service. The host agent supplies its JavaScript
sandbox. Business calls use admitted HTTP bindings and PAT authentication. The
experiment removes active Edge MCP/OAuth mounts; historical protocol source and
baseline tests remain. This is not a completed source purge or plugin rollout.

## Context volume, recovery and unfamiliar APIs

For 1,000 Pages read in batches of 100, both code variants produced the correct
`Red:500, Blue:500` result. SDK input was 80,610 tokens, compared with 82,435 for its
25-Page aggregation in the paired run. These are cumulative model input counters,
not measured peak context windows. Data stayed in script execution rather than
being printed in full to the model.

| 1,000-Page aggregation | Correct | Input tokens | Estimated credits | Time |
| --- | ---: | ---: | ---: | ---: |
| Complete MCP | No: 500/400 | 264,922 | 0.166338 | 24.6 s |
| MCP search/execute | Yes | 97,867 | 0.077038 | 19.5 s |
| SDK | Yes | 80,610 | 0.038440 | 22.5 s |

The MCP failure remains included. Its cost/time does not represent the same
successfully completed work. The observed wrong result is not proof of an
intrinsic protocol limitation.

Recovery used two fresh ephemeral Codex contexts and worker processes for one
12-Page workflow. Only workspace files and CMS state survived. All three variants
read a checkpoint, completed the remaining work and left every Page at revision 2:
no duplicate writes. Distinct thread IDs and read commands are retained. This
simulates loss of model history; it does not claim a native compaction event.

| Two-phase recovery | Correct | Input tokens | Estimated credits | Total time |
| --- | ---: | ---: | ---: | ---: |
| Complete MCP | Yes | 685,453 | 0.405864 | 122.2 s |
| MCP search/execute | Yes | 426,781 | 0.290905 | 136.9 s |
| SDK | Yes | 230,239 | 0.166012 | 78.8 s |

Six additional trials each received a freshly generated contract/capability ID,
HTTP QUERY path and required input property. All six made the correct actual
invocation. SDK and search/execute returned the exact unwrapped result, 2/2 each.
Both direct MCP responses retained an `output` envelope and failed the strict
result-shape check; they did discover and invoke the unknown API correctly.
This fixture uses real admission, PAT and Gateway code with an in-memory echo
Provider transport, rather than a native CMS workload. With only one capability,
SDK attempts cost about 20% more and took 24% longer than the MCP attempts. This
illustrates setup overhead; the strict final-response tasks did not all pass.

## Same-model comparison with the initial SDK

On reading, aggregation and bulk editing, both SDK versions passed 3/3 with
Luna/medium. The initial package used 0.293916 estimated credits and 3,282 output
tokens; experiment.3 used 0.142624 credits and 2,453 output tokens: reductions of
51% and 25%. Time fell from 94.6 s to 75.3 s. This compares the whole package and
skill workflow, with observed rather than controlled cache use. One recovered
initial-CLI argument error is included. There were no command-not-found errors.

An earlier three-trial version comparison was invalid: its manifest named
experiment.1 but a missing argument forwarded the default experiment.3 mount.
Those rows and their usage remain preserved and excluded from this comparison.
The corrected launcher probes the actual container's package version and digest
before any model call, compares them independently with the requested package,
and records the result. A zero-model-call preflight proves both versions and
rejects a deliberately mismatched mount.

## Measurement method and limits

- Codex CLI 0.156.1, GPT-6 Luna/medium, warm installed packages. Fixture preparation,
  worker setup, cleanup and independent scoring are outside measured trial time;
  Codex startup, model work and tools are included. Cold installation is excluded.
- MCP exposes the complete admitted catalogue, unlike the historical 64-tool
  partial-catalogue pilot. Both MCP variants forward actual admitted operations
  through the same native HTTP Gateway as the SDK. Generic sandbox execution is
  transported over MCP in the harness; SDK has no Ulvia business MCP tools.
- Search/execute is a prototype adapter over original MCP names/envelopes, not a
  benchmark of Cloudflare's implementation or every possible MCP client strategy.
- Credits apply the [published Standard Codex rates](https://learn.chatgpt.com/docs/pricing)
  checked 2026-12-06: input 2.5, cached input 0.25 and output 12.5 per million tokens.
  Formula: `((input-cached)*2.5 + cached*0.25 + output*12.5)/1e6`. Reasoning is not
  added again to output. These are estimates, not invoices. Cache was not controlled.
- All failed, invalid and recovered attempts remain visible. Missing usage is
  unknown. These small, single-model samples do not establish p95 or broad
  reliability. The original Sol/high results are historical, not a causal model
  comparison with these Luna measurements.

## Validation and evidence

The final same-worktree verification passed all ten static checks, then the
default suite passed 4,846 tests with 167 opt-in skips and no failures. Subsequent
stages passed standalone-Mongo tests, native image identity checks, crash/recovery,
Accounts and Forms browser journeys, Edge cold backup/restart/two-process isolation,
and fresh/restarted TLS. The performance-plan check covered 314 executors and
2,343 scenarios; it did not measure performance budgets. The final Edge journey
made 2,427 assertions. Logs and terminal state are retained in
`validation-v4c/{verify.log,verify-errors.log,job.json}`; the controller records
`state: complete`, `completedSteps: 3`, `exitCode: 0`.

Focused SDK/harness coverage passed 29 tests with one opt-in native skip before
full verification. It covers authorization/refusals, connection replacement,
redirect refusal, bounded responses/stream release, cache limits and harness
scoring. The two retained file-size warnings are cohesive fixtures/journeys:
`tests/integration/gateway/fixtures.ts` (252 lines) and
`tests/integration/instance/forms/journey.test.ts` (231 lines). They remain whole
to preserve their contract setup and sequential workflow readability; directory
fanout has no blocking errors.

The final model-output audit scanned all 44 `events.jsonl` files from v4b/v4c,
including invalid attempts and continuation phases: zero matches for the concrete
PAT token pattern. This bounded audit is not a general secret scanner. Worker
containers never received the host's Codex account credentials.

The persistent worktree is `~/.codex/worktrees/ulvia-http-sdk/CmsCore`, branch
`codex/ulvia-http-sdk`, based on `b3ce01bc7d3caeca1ef65157319c830516b82f04`.
Raw private artifacts live under `artifacts/client-agent/iterations/`:
`validation-v4b/{repeat,novel,clarification,scale,continuation}` and
`validation-v4c/{package-preflight,sdk-original-corrected}`. Each contains actual
model events, usage, scores and manifests. Source patches and untracked-file
archives preserve both source versions. The initial invalid comparison and the
mechanical scorer correction are retained, not rewritten as successful trials.

The package remains a local experimental tarball, not a registry publication.
See [distribution commands](../../infra/client-sdk/README.md),
[agent runner](../../infra/client-agent/README.md) and
[packaged skill](../../packages/platform/client/SKILL.md). No merge or deployment
was performed.
