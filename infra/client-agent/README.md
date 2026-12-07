# Real-agent Ulvia integration pilot

This runner uses the actual logged-in Codex CLI. Model and reasoning are explicit
run options; use the same settings across variants. The original historical pilot
used `gpt-6-sol/high` for 90 trials; optimization calibration uses
`gpt-6-luna/medium`, as authorized by the user. Cross-model differences are never
reported as integration savings. Published credit rates produce estimates, not bills.

## Run and follow

Prepare the SDK package and installed consumer using
[the client experiment](../../docs/quality/2026-12-06-http-client-experiment.md).
Linux, Docker, the existing Codex login, Bun and Node are required. No account
credential is copied into a worker. Source scripts are English; mission text is
identical across variants except for integration access instructions and fresh IDs.

```sh
bun run infra/client-agent/fixtureSelftest.ts artifacts/client-agent/fixture-selftest-new
bun test tests/integration/client-sdk/harness/agentScore.test.ts
bun run infra/client-agent/launch.ts artifacts/client-agent/my-campaign
```

`launch.ts` first runs `bun run verify`, retaining both logs. Only a successful
verification starts the configured model trials (90 with defaults), so verification load does not contaminate
measured durations. `job.json` reports that phase, PID and exit status. During the
campaign, `trials/progress.json` reports completion counts; `results.jsonl` retains
each actual attempt; `summary.json` retains totals by variant. Existing output locks
are never overwritten. There is no automatic provider-failure retry or resume.

For a smaller calibration after focused tests and native fixture checks (run full
`bun run verify` before final handoff):

```sh
bun run infra/client-agent/run.ts --model=gpt-6-luna --reasoning=medium --repetitions=1 --missions=read,aggregate,conflict --variants=mcp,mcp-code,sdk --output=artifacts/client-agent/new-calibration
```

## Experimental conditions

Ten missions cover reading, a narrow edit, creation, publication, eight-page bulk
editing, 25-item pagination, aggregation, full versioned-guide reading, a real
revision conflict injected after the first read, and a real non-administrator PAT
refusal. Three repetitions across three variants give 90 attempts. Variant order
rotates across missions/repetitions. Each trial starts a fresh model context and a
fresh command container. Task-owned Pages are seeded and cleaned between trials
on one native CMS; a separate sentinel Page must remain unchanged.

- `mcp`: the complete original Ulvia MCP catalogue plus generic execution. The
  adapter drains every catalogue page before exposing it, avoiding the historical
  client behavior that ignored pages after the first 64 tools.
- `mcp-code`: exactly `search` and `execute`. Search discovers original MCP names
  and schemas; JavaScript calls `await mcp.call(name, arguments)` in its container.
  This is an explicit adapter, independent of experimental Codex Code Mode flags.
- `sdk`: the generic execution tool and installed SDK/CLI with the bundled skill.
  Ulvia business calls use the SDK's admitted HTTP bindings.

Code Mode search returns five compact matches; exact lookup returns the original
input schema, complete description and annotations. Ranking favors capability
identities over shared documentation footers. Result envelopes remain original.
Both MCP variants forward admitted operations to the same real native HTTP Gateway
as the SDK. This isolates the client integration; it does not benchmark the old OAuth handshake or
every original server transport detail. All variants' generic environment access
is carried by MCP; the SDK arm exposes no Ulvia capability tools. The shared Codex
model may have its own internal tool execution format. These are integration
comparisons, not a claim that one model uses no code internally.

## Isolation and verification

Codex runs on the host using its normal saved authentication. Its host shell,
plugins, remote plugins, apps, web search and delegation are disabled for the trial
invocation. The trial's own connector is explicitly approved only for the isolated
benchmark service. Worker commands execute inside disposable Docker containers,
with the SDK mounted read-only only in that variant. Workers have no host repo,
Docker socket or Codex account credential mount. Their PAT belongs to disposable
CMS state. The private control API has a separate secret never supplied to workers.

The controller reads actual state independently of the model's completion claim.
Tests reject fabricated counts, collateral edits, lost concurrent changes, missing
refusal evidence, fabricated mutation receipts and incomplete guide slices. Edits
require a read-back at the saved revision. Conflict scoring accepts both a fresh
preventive read and recovery after 409; a guessed revision cannot pass. All ten controller scenarios also
have a deterministic native self-test; these are fixture checks, not model results.

Trials have five-minute deadlines, 60 agent tool-call limits and a 400-Gateway-request
bridge budget (MCP RPC observations do not consume this budget twice). Worker processes are removed before state verification. Provider or
runner failure interrupts the campaign and preserves its partial results. A task
deadline is retained as a failed/unfinished attempt; missing usage is marked,
never interpreted as free execution. Private connector/PAT configuration is removed
at the end of each trial. Remaining logs stay under private artifact directories.

## Measurements and limits

The runner captures real Codex JSONL input, cached-input, output and reasoning
usage, elapsed trial time, tool calls and independent success. It also distinguishes
MCP RPC calls from native Gateway forwarding requests. Response byte counts are
decoded body sizes, not compressed network transfer or total internal Provider
traffic. Timing includes Codex startup and agent work; installed-package preparation
is excluded. Cache usage is observed, not controlled. Inference-request counts are
not exposed by the collected JSONL stream and are not invented.

Summaries retain failed attempts and missing-usage counts. Token sums exclude
unreported usage and must be treated as incomplete when any is missing. Compare
success rate and per-mission results before drawing conclusions from a mixed-task
median. No p95 claim is meaningful from three repetitions per mission/variant.
There is no newly generated custom-contract mission, image/capture mission or cold
installation comparison in this first 90-trial pilot.

Codex execution/authentication and JSONL usage follow the
[official non-interactive CLI documentation](https://learn.chatgpt.com/docs/non-interactive-mode).

Protocol `identity-ranked-compact-sdk/v3` also uses explicitly quoted mission IDs
for every integration and compact SDK `search()` output. SDK bootstrap loads the
packaged skill; README is conditional on advanced needs. Reused plans remain
bounded, credential-scoped and independent of fresh server authorization. Each
manifest pins source provenance and the installed SDK version/digest. Preserve
older raw trials and score corrections rather than rewriting their outcomes.


## Final validation and package identity

The [2026-12-07 validation report](../../docs/quality/2026-12-07-sdk-economy-validation.md)
retains the corrected same-model comparisons, context recovery and final verification.
`validation.ts` orchestrates mechanical checks and additional model workloads. Its
`--finish` mode first performs a zero-model-call package preflight, then three
initial-SDK trials and full repository verification:

```sh
bun run infra/client-agent/validation.ts artifacts/client-agent/my-finish --finish
```

This mode requires the preserved initial package at
`artifacts/client-sdk/baseline-experiment-1`; it makes paid model calls. Output
directories must be new. Before any SDK trial calls the model, the runner compares
the actual container package version/digest with the independently requested
package provenance. `runtime-package.json` records that proof. A mismatch refuses
before model execution, rather than silently benchmarking the default package.

Continuation trials start two fresh ephemeral contexts and worker processes while
retaining workspace files and CMS state. Host-owned SDK/config paths are reset
without following worker-written symlinks. Checkpoints must be bounded regular
files. This tests explicit recovery from saved files; it does not measure native
model compaction or guarantee permanent retention of the packaged skill.


## Multi-topic workflow campaign

`bun run infra/client-agent/workflows/campaign.ts <new-output-directory>` runs
five mechanical native workload checks, full verification, then 21 Luna/medium
trials: five topics across three integrations, and Page bulk edits at sizes 5 and
50. Topics cover full-Page metadata audits, conditional edits, 120 managed files with the normal 100-file page limit,
file metadata, installed collection details and complete guides from three contracts.
The model receives no private solution code or oracle. All timed trials start a
fresh context; packages are installed in advance. File bytes are uploaded during
fixture preparation, so this is not an upload-throughput measurement.

The trial controller allows 350 tool calls and 400 native requests per trial for
this campaign, with the existing five-minute deadline. `timeline.json` separately
records receipt times for CLI events without rewriting raw `events.jsonl`.
`interactions.toolWaves` counts intervals with one or more outstanding tool calls;
overlapping calls form one wave. This measures observable execution interactions,
not model inference requests. `toolWaitMs` is their interval union, while
`outsideToolWaitMs` includes CLI startup, generation, orchestration and all other
time. Neither number is pure backend CPU time or isolated inference latency.


Results and validation limits are retained in the
[2026-12-07 multi-workflow report](../../docs/quality/2026-12-07-multi-workflow-agent-benchmark.md).
Disjoint tool-execution intervals can also result from streaming/scheduling within
one logical batch. They must not be interpreted as model decision rounds or a
reliable inference-request proxy. Native Gateway requests remain separate from
agent tool calls: SDK orchestration can reduce the latter while increasing the former.


## Incremental SDK optimization

The [2026-12-07 optimization report](../../docs/quality/2026-12-07-sdk-optimization-experiments.md)
compares SDK packages on the same server with Luna/medium. `optimization/run.ts`
accepts a JSON plan with `stages: [{name, variant?, sdkPackage?}]`,
`cases: [{name, records?}]` and `repetitions`. A stage defaults to `variant:"sdk"`
and requires an immutable package directory. A `variant:"mcp"` stage omits
`sdkPackage` and uses the complete MCP catalogue on the same backend. Use a new output:

```sh
bun run infra/client-agent/optimization/run.ts artifacts/client-agent/new-optimization /path/to/plan.json
bun run infra/client-agent/continuation/run.ts artifacts/client-agent/new-recovery --variants=sdk --sdk-package=/path/to/sdk
```

These commands make paid model calls. Validate the candidate first; the optimization
runner itself does not run full verification. It rotates stage order, verifies each
worker's mounted package, retains failed work and never retries provider failures.
The report preserves the final full-suite failures and targeted follow-up rather
than presenting the campaign as a green full verification.


The [matched-panel report](../../docs/quality/2026-12-07-matched-panel-agent-benchmark.md)
compares classic MCP with both SDK versions on seven identical scenarios, twice
each (42 trials). That campaign passed full verification first. It reports all
attempted costs and an equal-success comparison that removes an entire failed
scenario/repetition triplet from every column. Never combine unrelated campaign
totals or multiply their percentage changes to claim a measured global result.
