# SDK optimization experiments — 2026-12-07

Completed: 42 real-agent attempts/phases, including the preserved initial failure.
The retained rich-discovery package passed all 13 paired comparison attempts.
Final full verification remains non-green for the failures documented below.

The retained candidate is richer discovery: input signatures, actual result field
names and enums, effect metadata, and schema-aware ranking of list queries.
The default skill avoids extra discovery pages and does not enable disk caching
or prescribe helper functions. All comparisons use GPT-6 Luna/medium.

## Initial component pilot

Three workflows (single read, 120-file audit, eight-Page edit), one attempt each.
Each later stage added a feature/guidance layer to the preceding experiment.
All rows retain actual costs, including failed work.

| Variant | Passed | Total seconds | Estimated credits | Output tokens | Metadata requests |
| --- | ---: | ---: | ---: | ---: | ---: |
| baseline | 3/3 | 81.3 | 0.251794 | 2513 | 16 |
| combined | 2/3 | 68.2 | 0.209440 | 2062 | 14 |
| helpers | 3/3 | 88.9 | 0.245729 | 2879 | 36 |
| disk | 3/3 | 92.6 | 0.260777 | 3111 | 25 |

The initial combined-search file audit incorrectly reported zero public files.
Its program tested `file.public` instead of the declared `file.visibility` string.
Input-only discovery did not show enough result structure. The raw failure remains
unchanged and is excluded from equal-success claims. The corrected discovery shows
actual output fields and small enums, not contract-specific advice or hardcoded
file-field names.

Default helper advice did not produce a useful gain in this pilot. Inspection of
the executed scripts found no helper calls; one agent scanned 22 discovery pages.
This tests actual agent behavior/guidance, not the intrinsic speed of the helper
implementations. `collectPages` and `mapLimit` remain optional SDK APIs. Their tests
cover pagination bounds/loops and bounded parallel work settling before rejection,
with no automatic retry.

Disk caching reduced repeated schema loads in a controlled three-process test:
18 native requests became 15 (nine schema lookups became three, plus three catalogue
fingerprint checks). Two observed runs were roughly 1.3–1.4 seconds versus 1.1 seconds.
In the real-agent pilot, however, short processes often did discovery or touched
only one capability. Thirteen catalogue checks outweighed saved schema requests.
The option remains opt-in and is absent from the default agent recipe.

## Corrected discovery, two-pass comparison

Both packages passed six of six attempts: the same three workflows, twice, with
version order rotated. This is a new paired comparison; it is not a rescore of the
failed pilot.

| Metric | SDK experiment.3 | Rich discovery experiment.8 |
| --- | ---: | ---: |
| Cumulative seconds | 189.0 | 135.8 |
| Input tokens, cached included | 605,259 | 410,549 |
| Cached input | 509,312 | 320,128 |
| Output tokens | 5,777 | 3,697 |
| Estimated credits | 0.439408 | 0.352297 |
| Agent tool events | 37 | 22 |

Observed changes: time −28.1%, cumulative input −32.2%, output −36.0%, estimated
credits −19.8%. Cache use was not controlled: the second simple-read attempt cost
more with rich discovery despite fewer tool events. Per-case results and both
repetitions remain visible; cumulative totals are not a universal improvement.

The three-workflow totals also hide a cost regression on a simple read. Across
two attempts per workflow:

| Workflow | Baseline seconds | Rich seconds | Baseline credits | Rich credits |
| --- | ---: | ---: | ---: | ---: |
| Single read | 39.6 | 32.6 | 0.092618 | 0.123870 |
| 120-file audit | 76.1 | 42.9 | 0.151811 | 0.102074 |
| Eight-Page edit | 73.2 | 60.4 | 0.194980 | 0.126354 |

## Independent confirmation

Both versions passed all seven distinct workflows, once each, with rotated order.
The same current server served both SDK versions. Packages, model and reasoning
were pinned; all attempts have usage. This is a separate confirmation set.

| Metric | Baseline experiment.3 | Rich experiment.8 |
| --- | ---: | ---: |
| Cumulative seconds | 234.9 | 224.4 |
| Input, cached included | 749,118 | 632,200 |
| Cached input | 580,992 | 488,576 |
| Output | 7,625 | 7,169 |
| Estimated credits | 0.660875 | 0.570816 |
| Agent tool events | 43 | 34 |

Changes: time −4.5%, input −15.6%, output −6.0%, estimated credits −13.6%,
agent tool events −20.9%. Metadata requests fell from 63 to 39. Total native HTTP
requests increased from 304 to 331: fewer agent tool events do not imply fewer
backend requests. On the 50-Page task, both made 50 updates; rich discovery led
the agent to make 150 Page reads instead of 100. No server batch optimization
or operation-count improvement is claimed.

| Workflow | Base seconds | Rich seconds | Base credits | Rich credits |
| --- | ---: | ---: | ---: | ---: |
| seo-audit | 26.0 | 19.8 | 0.057364 | 0.053757 |
| conditional | 41.6 | 35.0 | 0.111158 | 0.095438 |
| collections-audit | 21.5 | 24.1 | 0.038498 | 0.041585 |
| cross-guides | 30.2 | 30.5 | 0.060231 | 0.073031 |
| bulk50 | 44.1 | 38.9 | 0.156728 | 0.107264 |
| publish | 41.9 | 49.5 | 0.139900 | 0.149129 |
| conflict | 29.6 | 26.7 | 0.096997 | 0.050612 |

Collections, complete guide reading and publication did not improve in time.
The retained default is a modest aggregate improvement on this set, with larger
benefits in the smaller discovery-heavy comparison. Neither series supports
a general 50–70% latency reduction.

## Working memory

Both arms explicitly request a checkpoint in the phase-one mission. The memory
variant changes only the packaged skill's advice to keep compact checkpoints and
reusable scripts. This measures the incremental advice over an already resumable
prompt; it does not compare checkpoint recovery against no checkpoint, nor native
compaction against a persistent context.

Both two-phase runs passed: six Pages changed in phase one, the other six in a
fresh context, all 12 ending at revision 2 with unrelated fields preserved. No
already completed Page was written again. Both arms read the checkpoint; neither
saved a reusable script, so script reuse itself was not evaluated.

| Metric | Rich skill | Extra checkpoint advice |
| --- | ---: | ---: |
| Phase-one seconds | 38.0 | 33.3 |
| Phase-two seconds | 28.0 | 32.6 |
| Total seconds | 66.1 | 65.8 |
| Input, cached included | 161,239 | 138,056 |
| Cached input | 126,080 | 112,384 |
| Output | 2,406 | 2,197 |
| Estimated credits | 0.149493 | 0.119739 |
| Agent tool events | 9 | 7 |

Total time was effectively unchanged (−0.3%); output fell 8.7% and estimated cost
19.9%. Phase two was slower and more expensive with the extra advice. Cache use
varied substantially, and there is only one two-phase run per arm. This is a
favorable but unreplicated cost signal, not evidence of stable latency savings.
The default package remains experiment.8; experiment.9 is preserved as a skill-only
candidate rather than selected on this one comparison.

## Batch transport and measurement limits

The prior 50-Page SDK run spent 5.246 seconds in observed tool-execution intervals
out of 34.313 seconds total. Even eliminating all that wait would save only 15.3%
on that local run with unchanged generation/orchestration. This is a profiling
headroom assessment, not an implemented server-side batch benchmark. Remote-network
latency can change the result; no production batch endpoint was added here.

CLI JSONL exposes usage and tool events, not inference-request identity/count.
Disjoint execution intervals must not be presented as LLM rounds. All experiments
start fresh ephemeral contexts and workers, except retained workspace files in
the explicit two-phase recovery tests. Packages are preinstalled; setup, cleanup
and independent scoring are outside trial timing. Codex startup/model/tools are
included. Shared-host load and cache are observed rather than controlled.

Estimated credits use the [published Standard Luna rates](https://learn.chatgpt.com/docs/pricing) checked 2026-12-06: input
2.5, cached input 0.25, output 12.5 per million tokens, with reasoning not added twice.
Formula: `((input-cached)*2.5 + cached*0.25 + output*12.5)/1e6`. These are estimates,
not invoices. No cross-model or p95 claim is supported. Do not multiply these
SDK-to-SDK reductions by historical MCP reductions from different trials.

## Validation and artifacts

The first full verification passed before the corrected output-shape/ranking
revision (`validation/verification.json`: exit 0). Final-source `bun run check`
passed all ten checks; its default suite passed 4,865 tests with 167 explicit skips.
The installed Node SDK experiment.8 journey passed 43 assertions on real
Edge/Provider/Mongo. Crash recovery and both TLS runs also passed.

Final-source `bun run verify` nevertheless returned 1 and remains recorded as
failed: the Accounts journey received a revision conflict creating a workflow
trigger, and Edge smoke could not create its second Compose network because
Docker's default address pools were exhausted, before application startup.
Accounts uses direct capability HTTP rather than new SDK metadata; no workflow
or installation code changed in this iteration. A single focused rerun passed
174 assertions (`finish-controller/accounts-rerun-errors.log`); this supports an
unreproduced transient conflict, without erasing the original failure. Edge smoke
was not rerun without its missing network prerequisite. No global pruning or
Docker daemon changes were performed.

Focused coverage includes rich schema omission/truncation, stable pagination,
schema ranking, bounded selected-page serialization, fresh authorization after
credential removal or demotion, cache isolation/expiry/corruption/symlinks,
pagination loops/volume, and parallel callbacks settling before failure. The
final focused suite had 48 passes, one opt-in native skip and 269 assertions;
the separate installed native journey covers that prerequisite.

Relevant coverage: [rich discovery](../../packages/platform/gateway/tests/client/catalogue.test.ts),
[shape bounds](../../packages/platform/gateway/tests/client/signature.test.ts),
[helpers](../../packages/platform/client/tests/helpers.test.ts),
[cache security](../../packages/runtimes/ulvia-client/tests/schemaFile.test.ts),
[fresh authorization](../../packages/runtimes/ulvia-client/tests/diskCache.test.ts),
[HTTP integration](../../tests/integration/client-sdk/http.test.ts) and
[installed native journey](../../tests/integration/client-sdk/native.test.ts).
The cohesive fixture scorer remains 181 lines to keep its shared receipt checks
readable; no mechanical split was made for the size advisory.

The final output audit covered all 42 `events.jsonl` files: no missing usage and
zero concrete disposable-PAT-pattern matches. This is a targeted output check,
not a general secret scanner. Worker provenance checks passed for every attempt.

The local recommended package is `@cyaxis/ulvia-sdk@1.0.0-experiment.8`; it was
packed and installed from `artifacts/client-sdk/cyaxis-ulvia-sdk-1.0.0-experiment.8.tgz`.
The Node consumer verifies shared client/error identity, replacement/logout refusal
and no credential printing. No public registry publication, push, merge or production
deployment occurred. Optional schema persistence is metadata-only, private and
origin/credential/catalogue scoped, with bounded entries, bytes and original expiry.
Fresh connection/call authorization remains server-owned; commands are never replayed.

Raw evidence lives under `artifacts/client-agent/optimization-20261207/`:
`pilot`, `refine`, `confirm`, `continuation-rich`, `continuation-memory`, controller
logs and analysis JSON. Every SDK worker probes the actual mounted package version
and digest independently of the requested package before paid model execution.
Complete source patches/untracked archives live in `source-pilot`, `source-rich`
and `source-final`. The intermediate package declarations were corrected to local
portable signature types before model execution; their runtime JS was unchanged.
All failed attempts remain preserved.

See [distribution commands](../../infra/client-sdk/README.md),
[agent runner](../../infra/client-agent/README.md) and
[previous multi-workflow benchmark](2026-12-07-multi-workflow-agent-benchmark.md).
