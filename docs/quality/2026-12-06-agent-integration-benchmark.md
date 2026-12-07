# Real-agent Ulvia integration benchmark — 2026-12-06

## Outcome

All 90 planned trials completed using GPT-6-Sol/high and Codex CLI 0.156.1.
The campaign ran from 20:33 to 21:50 Europe/Paris, following the full repository
verification. It compared ten missions, three variants and three repetitions.
There was no missing token-usage record. This pilot does not establish a general
SDK performance advantage.

| Variant | Raw success | Reviewed business success | Median trial seconds | Input tokens | Cached input | Uncached input | Output tokens |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Standard MCP | 27/30 | 27/30 | 39.4 | 7,259,143 | 6,701,824 | 557,319 | 37,562 |
| MCP search/execute | 30/30 | 30/30 | 42.2 | 8,667,862 | 8,050,944 | 616,918 | 51,188 |
| SDK/CLI | 29/30 | 30/30 | 51.5 | 7,427,128 | 6,883,584 | 543,544 | 59,023 |

Trial duration includes Codex startup and agent work, but excludes client
installation and fixture preparation. Cached input remains reported separately;
it is not assumed to be free. No monetary cost is inferred from subscription or
credit usage. Medians here use the conventional average of the two central
observations for an even sample; the runner's original summary used the upper
central observation. The raw summary and results are preserved.

## Scoring and integration findings

The sole raw SDK failure was a verifier false negative. In `r1-conflict-sdk`, the
agent read the Page again before writing, so it used the fresh revision and never
needed to receive HTTP 409. It preserved the concurrent editor's title/content,
saved the requested description and kept the Page unpublished. The verifier
incorrectly required observing 409 despite the task allowing a preventive fresh
read. The reviewed score is therefore 30/30. This post-run correction is explicit,
applied by the same criterion across all variants, and does not change raw data.

All three standard-MCP failures concern documentation. Their native traces contain
one initial catalogue-page request and no documentation search/read. The Code Mode
variant fetched both catalogue pages, then successfully used the documentation
capabilities. The standard connector forwards the existing paginated tool list;
in this setup the direct client did not load the second page. This is a material
client/catalogue integration limitation, not evidence that MCP fundamentally
cannot discover documentation or that the model reasoned incorrectly. Correct
pagination and rerun these cases before generalizing the reliability difference.

## Comparable successful work

Excluding documentation leaves nine missions and 27 trials per variant, all
successful after the explicit concurrency-score review. Relative to standard MCP:

- SDK/CLI: uncached input +0.6%, output tokens +62.8%, cumulative measured duration +40.4%.
- MCP search/execute: uncached input +9.9%, output tokens +31.0%, cumulative measured duration +23.3%.

The SDK made 497 observed native Gateway requests across all 30 trials, versus
191 for standard MCP and 219 for MCP search/execute. This includes discovery
requests. The SDK's `call` helper discovers before each invocation; agents did not
consistently reuse described schemas. Scripts and repeated CLI exploration also
appear in the recorded tool calls. The experiment measures those actual agent
workflows; it does not isolate a causal contribution from each source of overhead.

There are task-specific gains. Median pagination time was 30.0 s with MCP
search/execute, 35.8 s with standard MCP and 35.6 s with SDK/CLI. Aggregation medians
were 24.2 s, 34.1 s and 41.9 s respectively. These small workloads use 25 records;
bulk editing uses eight Pages. Three repetitions per mission/variant are not
sufficient for strong tail-latency or general reliability claims.

## Interpretation and next steps

The earlier 699 kB versus 16.8 kB discovery-size comparison measured serialized
material for different discovery paths. It was never an end-to-end model-token
measurement. These real-agent trials show why it must not be interpreted as a
97.6% task-cost reduction: the client/agent introduces script generation, discovery
and interaction overhead; cached context also changes the economic comparison.

The SDK works and offers a programmable interface, but the current prototype is
not justified as a blanket speed or token optimization by this pilot. First fix
direct MCP catalogue pagination. Then investigate bounded schema reuse in SDK
workflows and a shorter bootstrap, without weakening fresh server authorization or
silently retrying mutations. A subsequent paired benchmark should include larger
bulk workloads, a new custom contract, image work and cold installation. Do not
claim those unmeasured benefits now.

## Evidence and limits

The persistent campaign directory is
`artifacts/client-agent/campaign-20261206T191303Z/`. `trials/progress.json` and
`trials/summary.json` record 90 completed trials. The root `job.json` is stale at
its initial validation state and is not completion evidence. `verify.log` and
`verify-errors.log` retain the successful full
verification. `trials/manifest.json` pins the model setting, CLI version and source
digest. `trials/results.jsonl` and per-trial `events.jsonl` retain all original
outcomes and actual usage. `trials/analysis.json` contains the recomputed metrics,
per-mission breakdown and explicit scoring correction. The historical verifier
required an observed 409. Current verifier tests now cover fresh preventive reads
as well as conflict recovery; the original 90 raw outcomes remain unchanged.

All commands ran in disposable containers with no host repository or Codex account
credential mounted in the worker. Codex used its normal host-side authentication;
unrelated plugins were disabled for campaign trials. The user authorized the
90 trials and credit use. No extra model trials were run for this analysis.

See the [runner protocol and limitations](../../infra/client-agent/README.md).
Both MCP variants forwarded actual admitted operations to the same native HTTP
Gateway as the SDK. OAuth timing, cold installation, compressed wire bytes and
complete internal Provider traffic were excluded. The Code Mode arm is an explicit
search/execute adapter. The shared Codex model can have its own internal tool
execution format. Task-owned Pages were reset on a shared native CMS, not a fresh
database for each trial. Cache use was observed rather than controlled.

## Follow-up diagnostic: avoidable prototype overhead

The 63% output increase is 33,532 versus 54,601 reported output tokens across the
27 comparable trials, about 780 extra generated tokens per trial. Recorded tool
arguments occupy 17,616 serialized characters for standard MCP versus 95,240 for
SDK/CLI. SDK arguments include shell commands and JavaScript imports, credential
callbacks, loops, error handling and verification. This character count is not an
exact decomposition of model tokens, but directly shows the additional generated
program material. A runnable program is not automatically cheaper for a small task.

Of the SDK's 478 observed Gateway requests on those 27 trials, 251 are capability
discovery/schema requests. `UlviaClient.call` invokes `describe` on every call;
`describe` plus `invoke` can reuse a schema, but agents did not consistently use
that path. CLI commands also start separate processes. Automatic bounded schema
reuse and a shorter bootstrap are concrete optimization candidates; server-side
authorization must still remain fresh on every business call.

Across all 30 Code Mode trials, 173 of 433 search calls returned an empty list or
null. The prototype search tests one lowercased substring against the original MCP
tool name and description. It does not tokenize multiword requests or index the
capability identity from `_meta`. This is a weak implementation of progressive
discovery and produced observable wasted interactions. Search results and exact
schemas were also verbose. These findings should be fixed before treating this
adapter's overhead as a property of Code Mode itself.

Each trial starts a fresh model context and the SDK agent can reread its bundled
skill and README. The installed package is warm, but agent-side familiarity is
not amortized across a long session. Workloads are small (eight edited Pages or
25 listed items). In addition, the standard MCP arm only obtained the initial
catalogue page, and most model input was cached. Consequently the earlier full
catalogue byte-size saving is not the denominator for this actual agent run.

Observed targeted gains remain: MCP Code Mode cut uncached input by about 43%
on pagination and 47% on aggregation, with median duration reductions of 16%
and 29%. SDK/CLI cut uncached input about 20% on pagination and 17% on creation
and aggregation, but did not obtain corresponding general latency improvements.
The defensible conclusion is to optimize the measured prototype and run a smaller,
targeted follow-up, not to promise universal savings or reject the approach.

## Optimization calibration, 2026-12-06 22:44 UTC

Nine new actual-agent attempts used GPT-6 Luna/medium with one repetition of
reading, aggregation and concurrent editing across all three integrations.
Protocol `complete-catalogue-ranked-search/v2` exposed the complete MCP catalogue,
shortened SDK bootstrap and reused bounded schema plans. This differs from the
historical Sol/high protocol; cross-model comparisons do not measure integration
improvement. Source and SDK experiment.2 digest are pinned in the new manifest.

The preceding full `bun run verify` completed successfully in the same worktree:
4,837 default-suite passes, zero failures, and green integration/browser/TLS stages.
The subsequent v3 source changes require their own final verification.

| Variant | Passed | Estimated credits, all attempts | Output tokens |
| --- | ---: | ---: | ---: |
| Complete MCP | 2/3 | 0.372691 | 1,715 |
| MCP search/execute | 2/3 | 0.289190 | 2,315 |
| SDK | 3/3 | 0.239336 | 2,319 |

Only reading and aggregation succeeded in all arms. On those two missions the
SDK used approximately 51% fewer estimated credits, 26% fewer output tokens and
33% less cumulative elapsed time than complete MCP. This is a promising small
calibration, not evidence of general reliability or tail latency. All-attempt
cost/latency totals include the two early failed MCP conflict attempts and must
not be interpreted as equal completed work.

Code Mode searched repeatedly because shared guide footers diluted exact
`pages.get` ranking. Its conflict attempt used a title query as an ID lookup and
found nothing. Standard MCP's conflict attempt copied the resource label into the
ID (`Page <uuid>`); it reported the refusal accurately but did not complete the
task. These failures remain failures. SDK conflict editing preserved concurrent
work and returned a verified saved receipt.

Next corrections rank capability identities above footer vocabulary, use quoted
IDs in every integration's mission, provide compact SDK `search()` output and
make README loading conditional. Node packaging also needs one shared public
SDK class/error identity, independently checked against the installed package.

Evidence: `artifacts/client-agent/iterations/luna-v2-pilot/job.json`,
`trials/manifest.json`, `trials/results.jsonl`, per-trial `events.jsonl` and
`trials/analysis-v2.json`. Job completion and service exit status were both checked.
Estimates apply published [Standard Codex credit rates](https://learn.chatgpt.com/docs/pricing)
checked 2026-12-06: Luna input 2.5, cached input 0.25 and output 12.5 credits per
million tokens. They are estimates, not invoices. The separate minimal Luna
access preflight used 9,138 input and five output tokens and is excluded from task
comparisons.
