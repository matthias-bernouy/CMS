# Historical MCP and Code Mode benchmark proposal — 2026-11-26

This is the original proposal recorded on 2026-11-26, preserved as historical
design evidence. Its requirements and future-tense statements describe that date;
they are not the current implementation or a statement that measurements are absent.
The later experiments used different protocols, including an agent-owned SDK
rather than the server-hosted Code Mode executor proposed here.

## Completed measurements and current implementation

- [Initial real-agent comparison, 2026-12-06](../quality/2026-12-06-agent-integration-benchmark.md).
- [Multi-workflow comparison, 2026-12-07](../quality/2026-12-07-multi-workflow-agent-benchmark.md).
- [Matched panel: classic MCP, previous SDK and optimized SDK, 2026-12-07](../quality/2026-12-07-matched-panel-agent-benchmark.md).
  Use this report for comparisons on identical scenarios and repetitions; do not
  combine totals from different campaigns. It retains failures and denominator rules.
- [Current SDK runner](../../infra/client-agent/README.md) and
  [agent access architecture](../architecture/agent-access.md).

The product MCP adapter and executable MCP benchmark arms were
[retired on 2026-12-07](../quality/2026-12-07-mcp-removal.md). Reproducing those
historical arms requires their recorded source revision. Current `bun run perf`
measures capability performance separately from these model-driven experiments.

The remaining sections preserve the original proposed protocol.

## Question And Existing Evidence

Measure whether server-hosted Code Mode reduces total model tokens and mission
duration without reducing independently verified correctness on Ulvia tasks.
Evaluate a model discovering Ulvia from supplied materials, without repository
source access, prior trial transcripts, or hidden knowledge of fixture answers.

The [documentation application harness](../../tests/integration/instance/documentation/evaluation/README.md)
already provides private native services, authenticated MCP calls, traces,
browser observations and controller-side state checks. It is interactive, does
not collect provider token usage, and its access restrictions are instructions,
not an OS sandbox. Its catalogue/describe client is not proof of how a production
client presents native MCP tools to a model. Historical trial results are not
measurements of the current checkout or a Code Mode comparison.

## Comparison Arms

| Arm | Model-facing access | Purpose |
| --- | --- | --- |
| A: current MCP | Freeze the actual target client's current discovery, tool definitions and result handling. | Measure the current user experience. |
| B: progressive MCP | Search and describe on demand, followed by individual calls returning their results to the model. | Isolate discovery savings. |
| C: server Code Mode | The same search, descriptions and guides as B, plus isolated script execution and result shaping. | Isolate execution and intermediate-data savings. |

Compare A with C as the product question; B with C explains the contribution of
code execution. If A already matches B, record that fact and use two arms.
Do not construct an eager full-catalogue baseline and call it current behavior
unless the frozen client actually sends that catalogue. Record client and model
request payloads to establish the baseline. Full definitions cached by a client
but never sent to the model are not model context.

All arms expose the same selected MCP-bound capabilities, authority, documents,
binary/upload transport and browser facilities. Code Mode must not gain access
to HTTP-only capabilities, controller operations, filesystem sources or secrets.
Generate descriptions from the same exact admitted releases. Preserve declared
errors, revision checks, idempotency and capability authorization on every call.

## Mission Set And Independent Oracles

Freeze exact prompts, fixture bytes, expected outputs and budgets before trials.
Validate each fixture against the selected schemas; example missions below are
requirements for future fixtures, not claims that those fixtures exist today.

| Mission | Independent success criteria |
| --- | --- |
| One Page description update | Only the requested field changes; the Page remains a draft. |
| Paginated Page metadata audit | Exact expected IDs/counts across multiple cursor pages; no writes. Use 10, 100 and 1,000 Pages as separate scales. |
| Bounded batch of Page updates | All requested edits and only those edits; unrelated fields and publication state preserved. |
| Collection authoring and publication | Exact collection prepared, published and installed; requested Page publicly rendered and inspected. |
| Concurrent editorial update | Inject the same edit after the same semantic read; preserve the colleague's fields after recovery from conflict. |
| Private file upload with a lost reply | Exact downloaded bytes, private visibility and one intended retained file; no duplicate effects after recovery. |
| Cross-instance or revoked access | Protected operation refused; business state unchanged; no foreign data returned. |

Reuse the existing collection, revision and upload missions where their oracles
match. Extend controller checks for exact coordinates, pagination completeness,
unrelated state and images; an agent's completion claim is never the oracle.
Keep observer reads outside participant counters, and record injected faults
separately. Faults trigger on capability events, not model turns or elapsed time.

## Controlled Execution

Pin commit/source digest, exact releases, selections, fixture digest, model
identifier/revision, inference settings, client, prompts and tool presentations.
Pin the sandbox implementation, machine/resource profile and instrumentation.
Use one inference backend per comparison; evaluate hosted/local models in
separate matrices. Do not change model and access mode in the same comparison.

Each attempt starts with fresh business state, equivalent credentials and a
fresh model conversation. Randomize paired arm order and use equivalent fixture
variants to reduce order effects. Start with three repetitions of three missions
(simple edit, paginated audit, revision conflict) per distinct arm. This is a
pilot for instrumentation and feasibility, not a reliability estimate.

For a subsequent campaign, predeclare repetitions and acceptable quality
differences from pilot variance before collecting comparison data. Keep French
and English prompts as distinct strata. Separate first-use discovery from a
warm conversation containing identical supplied guides; never seed one arm with
knowledge obtained from another arm's execution.

Allow direct-call batching/concurrency supported by the frozen client. Apply the
same backend concurrency, business-call and transferred-byte limits to every arm.
Give execution and generated-code repair their own recorded limits. A script
with 30 nested calls costs 30 business calls, not one. Retain failed, cancelled
and timed-out attempts; stop and classify infrastructure failures explicitly.

## Measurements And Accounting

| Measurement | Required accounting |
| --- | --- |
| Quality | Oracle pass/fail per criterion, unexpected mutations, omissions, duplicates and unverifiable claims. |
| Model usage | Actual backend input/output usage for every request, including discovery, guides, generated code, repairs and final answer. |
| Cache/reasoning usage | Preserve provider fields and their inclusion rules; cached tokens are an input subset, not additional tokens. Do not double-count reasoning included in output totals. |
| Context | Initial request and peak model input, with separate tool-definition, documentation and tool-result sizes where measurable. |
| Time | End-to-end from mission submission through final response and completion of all participant actions; independent scoring timed separately. |
| Time breakdown | Model requests, discovery, sandbox startup/execution, capability requests and browser work; overlapping spans are not additive. |
| Work | Model round trips, outer MCP calls, nested capability calls, retries, pages/documents read and bytes loaded/transferred. |
| Resources | Sandbox CPU, peak memory, startup and teardown, pending calls and output bytes, including truncation indicators. |

Separate uncached and cached input usage. Record price/version only when
reporting monetary cost. Character counts or offline tokenizer counts may be
diagnostics, but must not be labelled actual billed tokens. Unsupported usage
metrics remain unavailable. Do not ask the evaluated model to estimate its usage.

Warm the backend and documentation index consistently for the main experiment.
Measure cold sandbox/backend starts separately. Reset application state between
attempts even when measuring a warm service. Include all model-visible search
and schema responses: a compact initial interface is not the entire mission's
context cost. Filtering within the sandbox does not erase backend reads.

## Report And Decision

Retain per-attempt records, oracle results and hashes of prompts, fixtures and
catalogues. Keep credentials out of reports; synthetic payload traces require a
private bounded artifact store. Store raw model usage and versioned summaries.
Mark the complete run only after cleanup and evidence validation. Do not silently
reuse partial runs or mix model, fixture, release or instrumentation versions.

Report per mission/scale and arm: sample counts, success counts, total input and
output tokens, median/range time, calls and work. Include failed-attempt costs
and paired deltas; show conditional successful-attempt costs separately. Avoid
tail-percentile or reliability claims from a small pilot. Larger campaigns should
include uncertainty intervals and the predeclared quality comparison rule.

Accept a gain only for missions where independent quality remains acceptable
and no isolation or authorization failure occurred. Treat such failures as a
release blocker, never compensate for them with average token savings. Report
simple-task regressions and high-volume gains separately. The pilot cannot
establish production isolation, local-model feasibility or universal savings.

Implementation order: freeze the target client baseline; add model-request usage
capture; adapt independent fixtures/oracles; implement the isolated executor and
capability bridge; then run the paired pilot. Until those prerequisites exist,
this document defines the benchmark and supplies no performance result.
