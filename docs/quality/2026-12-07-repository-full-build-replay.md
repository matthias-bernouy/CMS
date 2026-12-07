# Repository availability: complete incident build replay

Date: 2026-12-07. Branch: `codex/repository-availability`.
Persistent worktree: `/home/matthias/.codex/worktrees/repository-availability`.
Runtime comparison: baseline `4e064dcfd` versus fix `e312017ce`.
Diagnostic harness: `5f5e43932`; this follow-up changes no production code.
See the [implementation report](2026-12-07-repository-availability-implementation.md)
for the runtime changes, contract compatibility and preceding validation.

## Result

The complete retained incident sources build successfully with the original
published digest and unchanged private sources. In three fresh-stack comparisons
per revision, median server build duration fell from 42.66 s to 3.01 s (14.19x).
The old client failed with HTTP 502 in all three trials while its server eventually
succeeded; the fixed client succeeded in all three trials.
A separate complete CMS/MCP preparation and publication journey took 6.86 s.
These are local measurements, not a production latency guarantee.

## Inputs and privacy

The operator explicitly authorized copying the single retained private source
snapshot `cyaxis-agency/general-blocs@0.2.0`, then the published release metadata
preceding its acceptance on 2026-12-06 at 22:57:38 Europe/Paris (21:57:38 UTC).
All input copies remain under the private, ignored `artifacts/full-build/input/`
directory, outside Git and Docker build contexts. No other private source, account,
secret, asset or site data was copied. No production service or data was changed.

- Source envelope: 128,404 bytes, SHA-256
  `bb8e18584b6f58ed925e45e0572a2d7bc95dfd672b9eb5e642506d21681bf101`.
- Editable source: 161 files, 29 Blocs, 29 examples, 12 TypeScript modules,
  29 CSS files, 58 HTML files, 62 JSON files and no assets. Source JSON digest:
  `sha256:212c05ab684dcc6eca940cde5ff9b1ad380d01daa46c01ef90050596d3c17d1a`.
- Expected published release digest:
  `sha256:44c13c3d4ac1947df4540d412e17b8ecb098f5400991e8a0e3e904dc67b226ae`.
- Historical archive: 198 immutable releases, 81,770,878 uncompressed metadata
  bytes; selected by file modification time before the cutoff above. Archive
  SHA-256: `a093e2ad240d4d501863c1afb8d3b36db19f4edda61b2381b36b82ce59d34bb8`.

The exact archive hashes pin the replay fixture. The time selection reconstructs
retained files preceding acceptance, rather than proving a historical filesystem
snapshot. The incident's production build took 71.00 s; local baseline duration
need not equal that host's duration.

## Matched complete Registry builds

The [manual diagnostic](../../tests/performance/benchmarks/collections/repository/full-build/README.md)
uses real upload, durable build, status, source retrieval and exact replay through
Edge, Provider and MongoDB. TypeScript, CSS, HTML, source materialization and
admission execute normally. There is no artificial build delay. A test preload
measures boundaries without recording sources, tokens or response bodies.
Each baseline/fixed pair runs serially on fresh disposable stacks, three pairs
in alternating order. Both Providers have 2 CPU / 4 GiB, Edge 1 CPU / 1 GiB and
Mongo 2 CPU / 4 GiB; container swap is disabled. Setup and historical restoration
are outside timing. Application readers start cold; filesystem pages may be warm.
Image identities and source revision labels are retained in
`artifacts/full-build/image-identities.json`.

| Metric | Baseline median | Fixed median |
| --- | ---: | ---: |
| Complete server build | 42,657.80 ms | 3,006.04 ms |
| Server duration range, three samples | 42,159.16–45,704.33 ms | 2,998.75–3,327.96 ms |
| Client result | 0/3 successful; fails after 17,476.51 ms | 3/3 successful; 3,918.28 ms |
| Before finalization | 1,027.88 ms | 1,224.33 ms |
| Finalization | 41,654.88 ms | 1,838.84 ms |
| Metadata read and verification | 40,730.33 ms | 804.10 ms |
| Metadata calls per build | 200 | 4 |
| Canonical metadata bytes loaded | 81,772,899 | 383,157 |
| Actual TypeScript bundling | 12 calls; 23.38 ms | 12 calls; 25.86 ms |
| Process CPU during build | 42,891.55 ms | 2,971.89 ms |
| Sampled process RSS during build | 1,628.62 MiB | 619.46 MiB |
| Container lifetime memory peak, including setup | 2,511.75 MiB | 1,937.66 MiB |
| Exact low-level retry | 2,107.93 ms | 2,779.59 ms |

Metadata calls include the missing candidate probe. Baseline reads the 198 real
releases and the harness's small probe; fixed reads only this collection's three
preceding versions and the missing candidate. The same complete lineage checks
remain, including immutable version/resource evolution constraints. Roughly 95%
of baseline build duration is metadata validation, explaining why reducing those
reads changes the full build substantially. Twelve TypeScript bundling calls alone
are only part of compilation. Nested timers overlap and cannot be summed.
The low-level exact retry was slower after the fix in this sample and is retained
above. All six final releases match the original digest; private sources match by
canonical hash, and exact retries return `added: false` with the same digest.
All six primary containers report zero OOM kills.

Raw observations: `artifacts/full-build/{baseline,fixed}-4g-cold-{1,2,3}.json`;
aggregate: `artifacts/full-build/summary.json`.

## Complete CMS/MCP workflow

The separate `mcp.ts` runner uses actual browser OAuth, configured authoring,
namespace ownership, preparation/preflight, durable publication and status polling.
Its Provider uses 2 CPU / 2 GiB. One complete functional trial passed:

| Phase/result | Observation |
| --- | ---: |
| Source preparation/preflight | 2,595.03 ms; zero diagnostics |
| Durable publication through terminal status | 4,260.58 ms |
| Preparation plus publication | 6,855.68 ms |
| Operation acknowledgement, included above | 458.46 ms |
| Status requests | 5 successful polls; maximum 720.47 ms |
| Remote build, after preparation warmed verification | 2,000.13 ms |
| Saved-receipt retry | 447.69 ms; no second remote build |
| Container lifetime memory peak, including setup | 1,626.77 MiB; zero OOM kills |

The compiled digest and private sources are unchanged. Site installation state is
identical before and after publication. OAuth and disposable deployment startup
are outside the preparation/publication timer. The warm 2.00 s remote phase must
not replace the cold 3.01 s comparison median. One workflow trial does not establish
p95 latency or an SLA. Raw evidence: `artifacts/full-build/fixed-mcp-2g.json`.

## Capacity observation and validation limits

A preliminary baseline trial under a 2 GiB Provider cap was killed by the local
kernel before publication completed. The exact container ID and OOM evidence are
retained in `artifacts/full-build/baseline-2g-oom.log`. The earlier 2 GiB baseline
trial did finish, but lacked cgroup OOM counters. Both are excluded from primary
latency medians. Using 4 GiB for both revisions permits a matched comparison;
this neither changes a production budget nor proves a production OOM. The fixed
complete CMS workflow also succeeds under the original 2 GiB cap.

The initial task check passed all 10 checks before harness edits. The harness
was formatted and type-checked. A host restart interrupted the first final
verification and removed its temporary logs; all real-build measurement JSON
survived. Full `bun run verify` was therefore rerun at frozen `5f5e43932`, with
persistent evidence under `artifacts/full-build/validation-resumed/`.
The rerun passed all 10 static checks and its main suite: 4,891 passed,
167 optional tests skipped, zero failures, 44,263 assertions. Native image,
browser/capture, 18 content/observability tests, 39 Mongo tests (460 assertions),
static performance compatibility, maintenance frontend, Accounts, Forms, both
real MCP publication journeys (179 assertions) and fresh/restarted TLS passed.
The previously observed intermittent Events race did not occur in this run;
its earlier baseline reproduction remains relevant evidence, not a fixed issue.

The full command still exited 1: historical crash-upgrade and two-Edge hosting
could not create their second Docker network because the workstation's automatic
address pools were exhausted. These failures precede service initialization.
The original upgrade log is retained at `artifacts/upgrade-crash-SJvaLE/cli-0.log`;
the hosting error is in `validation-resumed/verify.log`. No unrelated networks
were pruned and daemon-wide address pools were not changed.

Focused replays keep production source and test assertions unchanged, using
ignored test preloads to allocate only their own two networks on explicitly
selected, uncontested subnets. Selection checks existing Docker networks and
host routes and retains the private network's isolation. Normal fixture cleanup
removes these networks. Historical crash-upgrade passes all 250 assertions.
Two-Edge hosting passes all 2,681 assertions, including cold backup, restore,
persisted restart, native captures and invalidation across two Edge processes.
Replay logs are `validation-resumed/upgrade-replay.log` and
`validation-resumed/edge-replay-dedicated.log`; exit statuses and candidate image
identities are retained beside them.
The first hosting preload refused its own identity check before allocation;
the corrected preload derives the disposable root from Compose storage paths.
This test-adapter failure and the original infrastructure failures remain in the
raw logs. Passing focused replays do not turn the original command's exit into 0.

The preceding six-scenario performance campaign's failed latency/operation-count
budgets remain documented in the implementation report. These supplementary
incident replays do not clear those budgets or establish concurrent capacity.
Timings come from a shared workstation. No production deployment or contract
upgrade was performed. Deployment and observation still follow the existing
versioned release process and the implementation report's action plan.
