# Multi-workflow agent benchmark — 2026-12-07

All 21 real-agent attempts completed with GPT-6 Luna/medium: seven workflows across
complete MCP, MCP search/execute and SDK experiment.3. SDK and search/execute passed
7/7 each; complete MCP passed 6/7. This is one attempt per workflow/integration.

On the six workflows completed correctly by both direct MCP and SDK, SDK reduced
cumulative input tokens by 65%, output by 12%, estimated credits by 60% and elapsed
time by 20%. The experiment does not establish a general 50–70% latency reduction.

## End-to-end results

Times include Codex startup, model work and tools, but exclude fixture preparation,
installed-package preparation, cleanup and independent scoring. Failed work remains
visible; its time is not treated as an equally completed task.

| Workflow | Complete MCP | Search/execute | SDK | SDK time vs MCP |
| --- | ---: | ---: | ---: | ---: |
| Full metadata audit, 30 Pages | 32.6 s | 28.4 s | 21.7 s | -33.5% |
| Conditional edit, 24 Pages / 6 eligible | 73.0 s — failed | 54.7 s | 26.5 s | not comparable |
| Metadata audit, 120 managed files | 29.5 s | 35.9 s | 26.0 s | -12.0% |
| Installed collection details | 30.8 s | 25.7 s | 20.9 s | -32.4% |
| Three-contract guide retrieval | 33.5 s | 38.5 s | 24.9 s | -25.6% |
| Edit and verify 5 Pages | 36.8 s | 45.1 s | 39.6 s | +7.8% |
| Edit and verify 50 Pages | 45.2 s | 46.1 s | 34.3 s | -24.2% |

## Tokens and estimated credits

Input counters include cached tokens and repeated model input. They are cumulative
usage counters, not a measurement of peak context. Output includes generated tool
programs; reasoning is not added again. The conditional MCP failure is excluded
from the equal-success comparison, while its raw usage remains in the artifacts.

| Workflow | MCP input | SDK input | MCP output | SDK output | SDK estimated credits vs MCP |
| --- | ---: | ---: | ---: | ---: | ---: |
| Full metadata audit, 30 Pages | 253,849 | 69,274 | 885 | 669 | -64.8% |
| Metadata audit, 120 managed files | 208,502 | 80,556 | 890 | 942 | -52.5% |
| Installed collection details | 299,743 | 81,424 | 894 | 625 | -60.1% |
| Three-contract guide retrieval | 179,201 | 67,284 | 1,102 | 960 | -65.2% |
| Edit and verify 5 Pages | 268,151 | 132,396 | 1,295 | 1,505 | -45.9% |
| Edit and verify 50 Pages | 318,172 | 103,919 | 1,545 | 1,141 | -66.3% |
| **Six comparable workflows** | **1,527,618** | **534,853** | **6,611** | **5,842** | **−59.7%** |

Estimated credits for those six cases were 1.0404025 MCP versus 0.4188615 SDK.
On the five comparable topics before the 50-Page case, output fell only 7.2%.
SDK output increased 5.8% for files and 16.2% for the five-Page edit. Code generation
does not universally reduce output; most savings here come from cumulative input.

The estimate uses the [published Standard Codex rates](https://learn.chatgpt.com/docs/pricing)
checked 2026-12-06: Luna input 2.5, cached input 0.25 and output 12.5 credits per
million tokens. Formula: `((input-cached)*2.5 + cached*0.25 + output*12.5)/1e6`.
Cache use was observed, not controlled. These are estimates, not invoices.

All three integrations on those same six successful workflows:

| Integration | Input, including cached | Cached input | Output | Estimated credits | Total time |
| --- | ---: | ---: | ---: | ---: | ---: |
| mcp | 1,527,618 | 1,271,680 | 6,611 | 1.040402 | 208.4 s |
| mcp-code | 806,916 | 611,328 | 7,494 | 0.735477 | 219.7 s |
| sdk | 534,853 | 440,576 | 5,842 | 0.418861 | 167.3 s |

## Tool calls are not inference requests

For 50 edits, direct MCP emitted 154 observed agent tool calls versus six SDK
environment calls. Native Gateway requests were 154 versus 161, including discovery
and documentation. SDK batches orchestration inside a program; it does not turn
50 business mutations into one server-side mutation.

The CLI JSONL stream does not expose inference-request identity/count. It therefore
cannot establish a reduction in actual LLM round trips. `timeline.json` preserves
receipt times and `interactions` counts calls and intervals with outstanding tools.
Overlapping calls share an interval; streaming or scheduling can split a logical
batch into several intervals. The 56 MCP intervals versus six SDK intervals on the
large edit are **not 56 versus six model decision rounds**. They are not a reliable
inference-count proxy. Time outside those intervals includes startup, generation
and orchestration; it is not isolated model latency.

Direct MCP already ran 32 tools in three intervals on the 30-Page audit, with up to
30 concurrent tools. SDK used four tool calls/intervals and still finished faster.
The shared Codex model/runtime execution format is not isolated by this experiment.
This compares integrations, not code execution against a forced one-tool-per-inference
baseline. The search/execute arm is the repository prototype, not Cloudflare.

## Business verification and workload limits

The private controller verifies actual CMS state independently of the final answer.
Page audits require every full Page read; conditional edits require unchanged skipped
revisions, preserved unrelated fields and read-back of saved changes. Bulk edits
retain the previous preservation/read-back checks. The MCP conditional attempt
updated eight Pages instead of six: it overwrote two pre-existing descriptions.
Its failure is retained, not regraded. SDK and search/execute each updated six.
This single predicate-selection error does not establish an intrinsic MCP limitation.

The file fixture holds 120 tiny files, 9,125 bytes total, with 40 public files. It
uses the normal maximum of 100 files per page and verifies observed file IDs and
unchanged metadata afterward. The actual recorded MIME types yield zero JSON files
despite some `.json` names; the oracle uses recorded metadata, not extensions.
Uploads happen during setup, so this is not upload or binary-throughput evidence.

The collection case has one installed collection/Bloc and no collection assets.
It tests discovery/detail reading, not large collection scaling. Documentation
checks require search and complete offset traversal for one selected-release guide
each from content, files and workflows. They do not grade comprehension or synthesis
of guide content. All trial contexts are fresh; long-session amortization is not
measured here. Packages are warm, and each block shares a native disposable CMS.

## Validation, environment and evidence

The initial same-worktree `bun run check` passed ten checks. Final source checks
also passed ten checks; 23 focused harness/network tests passed with 111 assertions.
Five deterministic native workflow checks passed before the 21 paid trials. All
seven SDK trials independently proved the actual installed experiment.3 package.

Full `bun run verify` ran on the workflow changes before the final two-line fixture
network adjustment: 4,852 default tests passed, 167 opt-in skips, no default failures.
Two later Compose journeys failed because Docker default address pools were exhausted:
historical upgrade/crash recovery and Edge cold backup/restart. Accounts, Forms and
fresh/restarted TLS passed. **Full verification is not green.** The performance-plan
checks are static compatibility evidence, not performance-budget measurements.

A first service launch also lacked Bun in PATH and stopped before paid calls. Both
failed launches/logs remain preserved. The final fixture reuses the repository's
bounded, route-aware disposable subnet fallback; no other project networks were
pruned and daemon settings were not changed. The final network adjustment passed
static checks, network allocation tests, five native checks and the real trials;
the full suite was not repeated after that fixture-only adjustment.

A model-output audit scanned all 21 event logs: zero matches for the concrete PAT
token pattern. No missing usage records were treated as free. Workers contain only
disposable workspace state, SDK and task credentials; no host Codex account credential
or Docker socket is mounted. No registry publication or production deployment occurred.

Private evidence is under `artifacts/client-agent/workflows-20261207/`:
`measurements/{topics,bulk5,bulk50}` holds raw events, timelines, scores and manifests;
`analysis.json`, `aggregate.json`, `failure-review.json` and `output-audit.json` hold
the derived results and audit. `measurements/job.json` records completion with exit 0.
`campaign-pathfix/verify{,-errors}.log` preserves failed full verification.
`source-final/{source.patch,source-untracked.tar.gz,source.json}` preserves the final
measured source on base `b3ce01bc7d3caeca1ef65157319c830516b82f04`. The private
`measure.py` records the explicit measurement continuation after environmental failures.

Samples are small, cache and shared-host background load are uncontrolled, and no
p95 or cross-model claim is supported. Preserve failed attempts and per-case results
when interpreting the six-case cumulative totals. See the [runner](../../infra/client-agent/README.md)
and the [previous validation](2026-12-07-sdk-economy-validation.md).
