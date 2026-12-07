# Matched-panel MCP and SDK benchmark — 2026-12-07

Completed: 42 real-agent attempts on one matched panel. Full repository verification
passed before measurements. Current SDK passed all 14 tasks.

This campaign compares classic MCP, SDK `1.0.0-experiment.3` and SDK
`1.0.0-experiment.8` on exactly the same seven scenarios, twice per integration.
The planned denominator is **14 attempts per column**, 42 total. Every timed run
uses GPT-6 Luna/medium. No totals from older campaigns enter this comparison.

## Panel and protocol

| Scenario | Identical workload and verification |
| --- | --- |
| SEO audit | Read all 30 full Pages; count empty descriptions and Red/Blue titles; no changes. |
| Conditional edit | Inspect 24 Pages; change only the six eligible empty Red descriptions; preserve the other 18 Pages and unrelated fields; read back saves. |
| Managed files | Follow normal 100-item pagination for 120 files; count actual bytes, visibility and MIME types; no changes. |
| Collections | Read every installed collection's details; count collections, Blocs, assets and listed Blocs; no changes. |
| Cross-contract guides | Search and fully traverse one selected-release guide per content/files/workflows contract; no changes. |
| Five-Page edit | Update only five base descriptions, preserve unrelated fields and read back each saved revision. |
| Fifty-Page edit | The same mutation and verification rules on 50 Pages. |

A single native disposable CMS/Provider/Mongo fixture serves all three integrations.
Task-owned data is freshly prepared and cleared between attempts; random IDs and
unique trial namespaces differ, while business shapes, counts, mission wording
and the independent oracle are the same. Variant order rotates by scenario and
repetition. Each attempt starts a fresh ephemeral Codex context and command worker.
No parallel model trials or heavyweight verification runs overlap the timed trials.

SDK directories are pinned and checked against manifest identities before each
SDK attempt. An independent worker probe checks the actual mounted version/digest
before any SDK model call. The SDK package code and skills are unchanged from the
previous experiment; the only runner change accepts an optional MCP stage in a
named-stage plan, preserving existing SDK-only plans.

Classic MCP exposes the full original Ulvia capability projection, draining all
catalogue pages. It forwards admitted operations to the same native HTTP Gateway
as the SDK. It does not time the old OAuth handshake or reproduce every removed
server transport detail. All arms have the same generic isolated execution tool;
only MCP exposes Ulvia capability tools. The SDK arms read their installed skill.

Packages are preinstalled. Trial time includes Codex startup, model work and tools;
it excludes fixture/worker preparation, cleanup and independent scoring. Limits
are 300 seconds, 350 agent tool events and 400 native Gateway requests per attempt.
Provider/runner failures stop execution with no automatic retry. Planned repeats
are independent attempts, not retries selected after a failure.

## Results

All 42 planned attempts completed: 14 per integration. Success counts were
**MCP 13/14, previous SDK 13/14, current SDK 14/14**. Two read-only reporting errors
remain failures; neither was retried. The second planned attempts succeeded.

For equal completed work, exclude the entire first SEO-audit triplet and the
entire first files-audit triplet from **all three columns**, leaving the same
**12 successful scenario/repetition blocks per integration**:

| Metric | Classic MCP | SDK experiment.3 | SDK experiment.8 |
| --- | ---: | ---: | ---: |
| Cumulative seconds | 511.4 | 404.0 | 321.2 |
| Input, cached included | 3,108,323 | 1,172,846 | 919,133 |
| Cached input | 2,678,272 | 899,840 | 695,808 |
| Output | 15,718 | 13,124 | 10,185 |
| Estimated credits | 1.941170 | 1.071525 | 0.859577 |
| Agent tool events | 476 | 69 | 48 |
| Native Gateway requests | 476 | 549 | 519 |

On these exact common blocks, previous SDK versus MCP: input −62.3%, output −16.5%,
estimated credits −44.8%, time −21.0%, agent tool events −85.5%.
Current SDK versus MCP: **input −70.4%, output −35.2%, estimated credits −55.7%,
time −37.2%, agent tool events −89.9%**.
Current versus previous SDK: input −21.6%, output −22.4%, estimated credits −19.8%,
time −20.5%, agent tool events −30.4%.

These are directly measured comparisons on one common panel. No historical
percentage was multiplied into another campaign's result.

All attempted consumption, including failed results and all otherwise successful
attempts excluded with their triplet, is retained below. These are **14 attempts
per column**, not equal successfully completed work:

| Metric | Classic MCP | SDK experiment.3 | SDK experiment.8 |
| --- | ---: | ---: | ---: |
| Cumulative seconds | 565.0 | 455.0 | 364.6 |
| Input, cached included | 3,492,716 | 1,341,148 | 1,032,083 |
| Cached input | 2,965,376 | 1,052,288 | 780,416 |
| Output | 17,309 | 14,629 | 11,361 |
| Estimated credits | 2.276057 | 1.168084 | 0.966284 |
| Agent tool events | 515 | 79 | 54 |
| Native Gateway requests | 515 | 593 | 557 |

Estimated consumption across all 42 attempts was 4.410425 credits, with no missing
usage. Failed work is not free or silently dropped.

## Workload results

Mean seconds across both planned attempts, including failed attempts. Success
fractions remain visible; use the common-block table above for equal-success
comparisons. Each cell shows mean seconds and passes out of two.

| Scenario | Classic MCP | Previous SDK | Current SDK |
| --- | ---: | ---: | ---: |
| seo-audit | 35.5 s; 1/2 | 30.7 s; 2/2 | 20.2 s; 2/2 |
| conditional | 58.1 s; 2/2 | 34.2 s; 2/2 | 31.5 s; 2/2 |
| files-audit | 31.2 s; 2/2 | 27.5 s; 1/2 | 21.3 s; 2/2 |
| collections-audit | 36.2 s; 2/2 | 26.9 s; 2/2 | 20.6 s; 2/2 |
| cross-guides | 34.9 s; 2/2 | 27.1 s; 2/2 | 26.8 s; 2/2 |
| bulk5 | 49.0 s; 2/2 | 42.6 s; 2/2 | 28.8 s; 2/2 |
| bulk50 | 37.6 s; 2/2 | 38.6 s; 2/2 | 33.1 s; 2/2 |

For 50 edits, all six attempts passed. Mean times were 37.6, 38.6 and 33.1
seconds: current SDK versus MCP −12.0%, a smaller latency gain than the aggregate.
The two large-edit attempts emitted 306 MCP agent tool events, versus 12 previous
SDK and nine current SDK events; native Gateway requests were 306, 321 and 314.

## Quality and failed work

The first MCP SEO audit read all 30 full Pages but reported 21 empty descriptions.
Independent counting of its actual tool response payloads found 22 empty and eight
non-empty descriptions, agreeing with the oracle. Its second attempt passed.
The failed attempt consumed 24.9 seconds and an estimated 0.179036 credits.

The first previous-SDK file audit paginated all 120 files and correctly counted
9,125 bytes and zero recorded JSON MIME types, but reported zero public files
instead of 40. Inspection of the actual executed script found `f.public===true`;
the declared field is `visibility`. No files changed. Its second attempt passed.
The failed attempt consumed 21.5 seconds and an estimated 0.038226 credits.

These are observed agent errors, not proof of an intrinsic reliability difference.
The raw scores and outputs remain unchanged. No current-SDK attempt failed.

The oracle checks actual native state independently of the model's completion
claim, preserving sentinel data and unrelated Page fields. Missing usage is never
treated as zero cost. Entire scenario/repetition triplets must pass in all three
arms to enter an equal-success cost or latency comparison. All attempted work,
including excluded triplets, remains in raw results and the all-attempt totals.

## Measurements and interpretation

Native Gateway requests on the common-success panel were 476, 549 and 519.
Current SDK used 9.0% more than MCP and 5.5% fewer than previous SDK, while taking
37.2% less total time than MCP. SDK orchestration does not combine many business
mutations into one server-side operation.

Observed tool-wait interval unions totaled 12.6, 23.9 and 19.4 seconds on those
same 12 blocks. These include tool/bridge execution, not isolated backend CPU.
Time outside those intervals includes CLI startup, generation and orchestration;
it is not pure inference latency. This experiment supports lower observed tokens
and agent tool interactions, not a measured inference-request reduction.

Input counters include cached tokens and repeated model input. They measure
cumulative usage, not peak context size. Output includes generated tool programs;
reasoning usage is not added twice. Tool events and native HTTP requests are
separate counters. The collected JSONL does not expose inference-request identity
or counts, so it cannot establish a number of LLM round trips.

Estimated credits use the pinned Standard Luna rates checked 2026-12-06:
`((input-cached)*2.5 + cached*0.25 + output*12.5)/1e6`.
The [published rate source](https://learn.chatgpt.com/docs/pricing) is retained in
the manifest. Cache use and shared-host background load are observed, not
controlled. These are estimates, not invoices. Two repetitions per scenario do
not support a p95, statistical significance or universal latency guarantee.

The file fixture contains tiny files (9,125 bytes total), so this is a metadata
and pagination benchmark, not upload throughput. The collection fixture contains
one installed collection/Bloc and no assets; it is not large-catalogue scaling.
Guide scoring verifies full retrieval, not comprehension. Long-session cache
amortization, installation, native compaction and other models are outside scope.

## Validation and reproducibility

The initial same-worktree `bun run check` passed all ten checks. After the optional
MCP-stage change, `bun run format` changed only the runner; its diff was reviewed.
Four invalid stage plans were refused before output creation, fixture startup or
model calls. Eighteen focused harness tests passed with 84 assertions.

**Final-source `bun run verify` passed (exit 0)** before the timed trials. The
default suite passed 4,865 tests with 167 explicit skips. Native Mongo, browser,
Forms and both TLS journeys passed. Crash recovery passed 250 assertions; Accounts
passed 163; the complete Edge backup/restart journey passed 2,476. No Docker-pool
failure waiver or targeted rerun was used in this campaign. The previous campaigns'
failed verifications remain historical evidence, not the result of this run.

Five deterministic native workflow checks passed before the paid trials.
The final audit verified all 42 event logs, 14 attempts per stage, exactly the
three stages in each of 14 blocks, and identical normalized business mission text
for each scenario. All 28 SDK worker probes proved their requested package:
14 experiment.3 and 14 experiment.8. No usage was missing; zero concrete PAT-pattern
matches were found in model event logs. This targeted check is not a general
secret scanner.

The source fingerprint was unchanged from manifest creation through completion:
`71d813852177c5d4be29d42f22aa576c6556ed8a2a30ac51c28b2cde2ac17898`.
Both exact SDK directories are also preserved under the campaign's `packages/`
directory, with hashes rechecked against the actual trial manifest. Runtime
versions, CPU characteristics and the exact fixture-image identity are recorded
in `environment.json`. Documentation links and `git diff --check` were checked
after the final report edits; no runtime source changed after verification.

Workers contain disposable task credentials, workspace state and read-only SDK
files. No host Codex account credential, host repository or Docker socket is
mounted in an agent worker. Codex uses normal host authentication with host shell,
plugins/apps, web search and delegation disabled in the benchmark invocation.
The private controller's authentication secret is not given to workers.

Raw evidence is under `artifacts/client-agent/matched-panel-20261207/`:
`plan.json`, `trials/manifest.json`, `trials/results.jsonl`, per-attempt events and
timelines, runtime package probes, `analysis.json`, `attempts.json`, the output
audit, source archive and controller logs. Both earlier campaign reports remain
historical; this report supplies a single matched denominator for all three arms.
No public registry publication, Git push, merge or production deployment occurred.
Verification uses ephemeral local registries for its publication tests.

See the [runner](../../infra/client-agent/README.md),
[previous multi-workflow campaign](2026-12-07-multi-workflow-agent-benchmark.md) and
[SDK optimization experiments](2026-12-07-sdk-optimization-experiments.md).
