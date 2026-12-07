# HTTP client and agent Code Mode experiment — 2026-12-06

## Scope

Isolated branch `codex/ulvia-http-sdk`, based on `b3ce01bc7d3caeca1ef65157319c830516b82f04`.
The original checkout is untouched. This is a local, unpublished experiment.

The production Edge composition in this branch mounts authenticated HTTP metadata
at `/.cms/client/contracts` and `/.cms/client/capabilities`. It no longer mounts
`/.cms/mcp`, its OAuth routes, uploads or connection interface. Existing admitted
HTTP capability bindings, versioned documentation and account PATs remain the
execution and authorization mechanisms. No server-side JavaScript executor is added.

The generic client is `@bernouy/ulvia-client` under Platform. Filesystem, environment
and CLI behavior live in the `@bernouy/ulvia-client-cli` runtime. The experimental
build combines them into one `@cyaxis/ulvia-sdk@1.0.0-experiment.1` npm archive,
containing the JavaScript SDK, `ulvia-client`, TypeScript declarations, README and
one bundled `SKILL.md`. Nothing is published or merged.

## Discovery and execution

Contract summaries and capability summaries are paginated. Full schemas are only
returned for an exact described capability. Cursors fence filters and release
identities. The server bounds catalogues to 256 contracts/4096 exposed capabilities,
pages to 50 entries and traversal concurrency to two reads. Describing a directly
selected contract avoids resolving unrelated selections; inherited-contract lookup
can still need the wider inventory. Metadata is administrator-only in this prototype.

`call` discovers then invokes; scripts should reuse `describe` plus `invoke` inside
loops. Every request resolves its PAT again. Prepared metadata grants no authority:
ordinary Gateway checks and Provider execution remain authoritative. There is no
unbounded client metadata cache or automatic command retry. JSON responses default
to 2 MiB, requests have deadlines, redirects are refused, and downloads retain real
streams. CLI downloads are capped at 64 MiB and remove incomplete files.

The CLI keeps a private local connection file, never accepts a PAT argument, and
reads the token from stdin. Disconnect removes that local file; remote revocation
remains a separate account operation. Skills are instructions, not a sandbox or
persistent model memory. An embedding agent must provide Node/JavaScript execution
and network access, and explicitly read the installed skill after installation or
context loss. Distribution-specific plugin wrappers are not implemented here.

## Measurements

`bun run infra/client-sdk/benchmark.ts` uses this checkout's generated official
inventory and the existing MCP projector. The recorded inventory has 20 contracts,
145 MCP tools (three pages), and 298 HTTP capabilities. Exposure policies differ.

| Serialized material | UTF-8 bytes |
| --- | ---: |
| Entire MCP tool catalogue | 699,347 |
| Bundled skill | 2,550 |
| Bundled README | 3,505 |
| Contract summary page | 6,223 |
| Targeted `pages.get` search | 1,081 |
| Exact `pages.get` description | 3,459 |
| Skill + README + those three HTTP results | 16,818 |

This particular discovery path uses about 97.6% fewer serialized bytes than loading
the entire MCP catalogue. These are **not token counts**, equal-work end-to-end
measurements, or an accuracy claim. Documentation reads, script source and business
results add context. Lazy MCP discovery or MCP wrapped in code can also avoid an
eager full catalogue. The savings come from discovery and local computation, not
from removing a protocol name.

Twenty adapter-only samples recorded medians of roughly 2.76 ms for all MCP pages
and 0.22 ms for targeted HTTP metadata projection. These exclude network, live
authorization, Provider execution and model inference. They do not predict user
latency. `call` adds a discovery request; `describe` plus repeated `invoke` uses one
description and one business HTTP call per item. One script may avoid intermediate
model turns but does not collapse those network calls or make mutations atomic.

## Evidence and reproduction

Baseline frozen install and `bun run check`: 10 checks passed. The final static
check also passes. Focused tests cover live HTTP/Gateway discovery, invalid input,
foreign/revoked/demoted PATs, explicit keyed writes without retries, binaries,
response bounds, deadlines/cancellation, redirect refusal, private connection files
and the HTTP-only runtime composition. Logs are retained under
`artifacts/client-sdk/` in this persistent worktree.

The locally packed archive installs with npm offline and runs under Node 24.11.1.
A separate native journey starts real Repository, Edge, Provider and Mongo processes
inside a disposable Docker network namespace. The installed CLI connects with a
real PAT, reads status/schema/skill and disconnects. The installed SDK creates,
reads and deletes a real page, reads a release guide and searches documentation.
MCP/OAuth public endpoints return 404. The journey passes with 43 assertions.

Reproduce package preparation from the workspace root:

```sh
bun run infra/client-sdk/build.ts
npm pack ./artifacts/client-sdk/package --pack-destination ./artifacts/client-sdk
npm install "$(pwd)/artifacts/client-sdk/cyaxis-ulvia-sdk-1.0.0-experiment.1.tgz" --prefix artifacts/client-sdk/consumer --offline --ignore-scripts --no-audit --no-fund
bun run infra/client-sdk/native.ts
bun run infra/client-sdk/benchmark.ts
```

The complete stable default suite now passes: **4,827 passed, 167 skipped,
0 failed**, across 1,304 files (42,813 assertions). The static check reports
10 passed and zero failures. The consumer declaration check and skill validator
also pass. Native client verification passes with 43 assertions; the corrected
Forms browser/recovery journey passes with 213 assertions; the SDK hosting/capture,
backup/restore and two-Edge smoke passes with 2,749 assertions. Fresh and restarted
TLS journeys both pass.

The original `bun run verify` command exited 1 because it retains diagnostic-stage
failures from before corrections: a missing SDK tests directory, a source-archive
check overlapping source edits, and an obsolete 11-tool Forms count (the HTTP
surface exposes 16). Those checks were corrected and rerun successfully. An extra
full-suite run during concurrent validation also hit a bootstrap deadline; its
isolated rerun and the final stable full suite pass. The entire `verify` command
was not restarted from the beginning after those corrections. Its remaining
browser, Mongo, publication, crash-upgrade, account, performance-harness and TLS
stages passed. Raw logs remain available; do not describe the initial command as
having exited successfully.

## Remaining migration work

MCP source adapters, protocol bindings, immutable admitted snapshots, OAuth domain
code and historical tests remain in the repository. Active Edge routes are removed,
but this is **not a complete source purge**. The Forms and hosting/capture smoke acceptance journeys now use PAT/SDK. Other
opt-in historical MCP journeys still require migration before a complete purge. No old
persisted state is imported or repaired by this client.

Before rollout: finish those removals and acceptance migrations, settle package
publication/ownership and plugin bootstrap packaging, then run paired agent tasks
with the same model, prompts, data and permissions. Record actual input/output
and cached tokens, inference turns, HTTP calls, retries, latency distributions,
correctness and authorization refusals. Compare the existing MCP, lazy MCP/code
and direct SDK paths. This experiment provides a functioning client and bounded
discovery; it does not yet prove end-to-end model savings or higher task success.

## Proposed real-agent pilot

Run 10 business missions against three integration variants, three repetitions
per mission/variant (90 executions): current MCP, progressive MCP with code, and
direct SDK/CLI. Pin the model and run settings, instructions, integration versions,
initial data, permissions and resource limits. Restore disposable state for each
trial. Include simple reads/writes, documentation discovery, bulk edits, pagination,
publication, images, conflicts and authorization refusals. Include a freshly
created custom contract to test discovery without relying on prior API knowledge.

An independent verifier checks actual final state, preservation of unrelated
fields and refusals; agent claims are not the oracle. Record actual model input,
cached and output tokens, inference turns, cost, end-to-end latency, HTTP traffic,
errors and retries. Separate cold installation/bootstrap from warm use. Preserve
all attempts and compare successful-task cost alongside success rate, rather than
hiding failures behind a cheaper average. This pilot is proposed, not executed.
