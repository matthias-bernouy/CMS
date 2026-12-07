# Repository availability: implementation and validation

Date: 2026-12-07. Code commit: `e312017ceb2b3f90baaab3909e232dd96acb67f6`.
Branch: `codex/repository-availability`.
Persistent worktree: `/home/matthias/.codex/worktrees/repository-availability`.

This implements the [incident diagnosis](2026-12-07-repository-availability-root-cause.md).
All mutations in this investigation were local source, test fixtures or disposable
containers. No production deployment, data mutation or service restart was performed.

## Changes and preserved guarantees

- Final publication loads the complete lineage of the candidate collection,
  including yanked releases, rather than every collection in the Repository.
  Immutable replay, version ordering, stable resource identities and contract
  dependency checks remain authoritative under the final write fence.
- Build authorization, finalization, status reads and private source getters use
  shared ownership fences. Private upload creation also uses a shared ownership
  fence: its existing fingerprint and quota fences still serialize allocation.
  Claims, transfers, suspensions, deletion and ordinary mutations retain their
  exclusive fences. Asset, commit and abort locking was not relaxed.
- Publication reuses the runtime verifier and a persistent collection reader;
  expensive validation does not monopolize the request thread. The compiler
  execution fence and its existing admission bounds remain in force.
- Historical catalogue pagination indexes lightweight coordinates and hydrates
  only the selected page. Contract/provider/workflow reads load their own kind.
  The legacy full listing still includes every eligible historical release;
  its internal collection pages contain at most 16 releases.
- At most four legacy listing metadata readers run together. Failed/cancelled
  requests drain their started readers; current installation state is projected
  afresh. Metadata verification capacity and immutable summary caches remain bounded.
- A bounded verification-proof cache retains at most 256 path/digest pairs and
  256 KiB. Heavy metadata remains bounded by its existing 64 MiB cache. Every
  read checks current bytes; changed bytes, failed loads and missing files cannot
  reuse an old proof. Results remain independent snapshots and assets are rechecked.
- A private, atomic `remote-build.json` checkpoint binds the upload, command key
  and operation to the exact digest, Repository origin/identity and namespace
  ownership revision. It contains no token or source bytes. Reads are bounded
  to 4,096 bytes and reject symlinks, malformed records and foreign bindings.
- A lost command response reuses its saved command key. A lost status response
  resumes the same operation. A terminal technical failure permits an explicitly
  requested new attempt against the same staged upload. A resumed operation
  returns its original `added` result; subsequent saved-receipt replays return false.
- Safe reads use at most three attempts within one ten-second budget. Build
  commands and individual status requests have ten-second transport budgets;
  status follow-up has a fifteen-minute window and six bounded backoff delays
  before returning a repeated transient failure. Business refusals are not retried.
- A direct administrator's synchronous `publish-collection` can await its durable
  build for up to 120 seconds. Ordinary reads, other actors, delegated calls and
  operation acknowledgements keep their existing budgets. Authority/token TTLs
  are unchanged. Client transport deadlines remain client-owned; the documented
  asynchronous publication workflow remains preferred for long builds.
- Public dependency failures identify the phase and distinguish HTTP, timeout,
  network, caller cancellation and busy storage. Optional status, duration and
  origin exclude tokens, private paths and upstream bodies. Unknown publication
  outcomes retain the preparation/digest and exact retry instructions.
- Verify and performance candidates use unique per-invocation image tags, preventing
  another worktree's build from silently replacing a candidate during acceptance.

## Contract compatibility

| Contract/artifact | Previous | Current |
| --- | --- | --- |
| `ulvia/cms.authoring` | 1.7.0 | 1.8.0 |
| `ulvia/cms.installations` | 1.8.0 | 1.9.0 |
| `ulvia/repository` | 1.5.0 | 1.6.0 |
| `ulvia/primary-provider` | 1.17.0 | 1.18.0 |

The preceding exact contract bytes/digests are retained. The optional error facts
are compatible additions; capability IDs, success schemas and publication data
remain unchanged. Existing pinned installations do not acquire a new selection
implicitly. New error fields require their declaring selected contract version.

## Reproducible volume measurement

The committed [benchmark](../../tests/performance/benchmarks/collections/repository/availability.ts)
uses 200 synthetic releases, eight collections, lineages of 78/29/23/20/20/15/10/5,
and 81,941,125 metadata bytes. Each phase has three measured samples. The same
benchmark ran in an isolated baseline checkout at `6481ebde3` and at the code
commit above. This measures filesystem/admission work, not public TLS latency.
The payload mostly contains translation strings; production Bloc validation CPU
and production hardware are not simulated. Timing values are local diagnostics.

| Phase | Before median | After median | `getMetadata` calls before → after |
| --- | ---: | ---: | ---: |
| Cold historical first page, 16 releases | 1,247.21 ms | 144.07 ms | 200 → 16 |
| Warm historical first page | 0.97 ms | 21.92 ms | 0 → 16 |
| Empty contract catalogue beside collection history | 1,092.74 ms | 0.37 ms | 200 → 0 |
| Publish an independent collection | 1,172.81 ms | 13.91 ms | 201 → 1 |
| Publish into a 78-release lineage | 1,151.80 ms | 505.56 ms | 201 → 79 |

The added lineage diagnostic uses the same fixture and three samples per code revision;
its script and raw `repository-availability-lineage-{before-6481ebde3,after-e312017ce}.json`
outputs are retained under `artifacts/performance/`. It loads 31,957,058 bytes
from the 78-release lineage instead of all 81,941,125 historical metadata bytes.
Counts include the exact candidate-coordinate probe, including a missing marker.
The warm page now checks the selected documents' current bytes instead of returning
only an old index snapshot. Peak process RSS across the complete benchmark fell
from 1,574,744 to 299,236 KiB; this is not a production Provider memory measurement.
Local raw artifacts are under `artifacts/performance/repository-availability-before-6481ebde3.json`
and `artifacts/performance/repository-availability-after-e312017ce.json`.

## Validation

Initial and final `bun run check`: 10 checks passed, zero failed, in the task
worktree. `bun run format` was applied and reviewed before the code commit.
The frozen-code full `bun run verify` main suite passed 4,891 tests, with 167
optional tests skipped, zero failures and 44,261 assertions. Verify separately
activates its real browser, Mongo, publication and TLS journeys; this does not
claim every optional external/performance scenario was executed.
The full command ran to completion and exited 1 solely because of the unrelated
Events race below. All other stages passed: native image publication, real
browser captures, content/observability recovery, static performance compatibility,
historical binary crash/rollback recovery, Accounts, Forms, both real MCP
publication journeys, cold hosting with two Edges, and fresh/restarted TLS.
The publication journeys passed 179 assertions and cold hosting passed 2,576.
The full log and focused evidence are retained in
`artifacts/repository-availability-validation/`.

Focused task evidence includes 108 HTTP/namespace isolation tests, 36 resilience
tests, 31 Gateway budget tests, and 28 staging/upload/real-Mongo ownership tests,
all passing. Static performance-plan checks cover 316 executors and 2,369 scenario
definitions; real measurement is reported separately below.

An unrelated intermittent Events concurrency failure also occurred in the Mongo
stage: `concurrent publication freezes one delivery, clears payloads and retries
lost receipts without duplicate business state` threw `Conflicting event payload`.
The Events/Gateway event sources are byte-for-byte unchanged from the baseline.
Five unmodified baseline replays passed; a baseline-only diagnostic injecting a
30 ms delay in the duplicate publication payload read reproduced the same error.
This exposes an existing deletion/check race and is not repaired in this scoped
Repository patch. The diagnostic changes only the disposable test process.
The complete 39-test Mongo stage passed unchanged on replay (460 assertions).
This replay does not erase the observed intermittent failure.

Representative regression evidence:

- [History isolation and concurrency](../../packages/features/repository/tests/repository-http/builds/concurrency):
  unrelated metadata reads, status latency, staging without blocking finalization,
  ownership transfer/lease loss, stable checkpoints and explicit terminal retries.
- [Metadata integrity](../../packages/features/repository/tests/repository-filesystem/reads/metadata):
  entry/byte eviction, current-byte tampering, failed loads, isolated DTOs and assets.
- [HTTP failures](../../packages/features/repository/tests/repository-http/transport/failures.test.ts):
  bounded transient retries, nonretryable statuses, cancellation and stalled bodies.
- [Real MCP journey](../../tests/integration/instance/publication/availability.docker.test.ts):
  seven failed status reads, one build submission, Provider restart, same-operation
  recovery, exact private sources and a real publication delayed beyond 16 seconds.
- [Compatibility](../../packages/surfaces/ulvia-provider/tests/capabilities/email/availability-releases.test.ts):
  preceding digests, exact executable retention and compatible minor evolution.

The full-kit test fixture now admits its immutable catalogue once instead of six
times per case. Complete bootstrap filesystem journeys use the existing 15-second
fixture budget; production interactive read deadlines were not raised.
The upload capability adapter (184 lines) and publication writer (189 lines)
cross the advisory size threshold. Their cohesive authorization and publication
sequence remains in one file for review; a mechanical split would obscure the
fence/order. Existing larger adapters retain their responsibilities, and retained
snapshot JSON is atomic. No directory-fanout error remains.

## Remaining limits and deployment plan

The measured campaign at frozen code commit `e312017ce` completed all six
scenarios and 60 validated measurements. Ten simultaneous publications completed
with zero errors/timeouts. The run is retained under
`artifacts/performance/runs/20261207T112558Z-e312017ceb2b-20616f1e/` with image
identities, source archive hashes, traces and operation counts.

The command still exits 1: the declared budgets were not met, and the shared
workstation makes timings diagnostic rather than a regression reference. Budgets
were not changed. Cold publication p95 was 5,764.73 ms against 2,000 ms; concurrent
publication p95 was 18,904.96 ms, with 31.74 requests/min against 200. Publication
used up to 96/112 internal requests against 15. The historical MCP list used 119
Mongo operations against 80 and 189 internal requests against 15. The functional
availability defects are covered by passing fault-injection tests; this is not a
claim that the complete performance plan or production capacity is accepted.

A previous diagnostic candidate produced five HTTP failures out of ten concurrent
publications at the old 15-second Gateway cutoff. Another intermediate candidate
exposed upload creation waiting behind publication; the narrow shared staging
fence addresses that path. These earlier runs are investigation evidence, not
like-for-like timing baselines.

1. Review the committed diff and normal versioned distribution receipt. Publish
   and deploy immutable Edge/Provider images through the existing release process.
2. Apply any contract upgrades explicitly through the existing reviewed system
   upgrade flow; existing selections and stored content need no implicit rewrite.
3. Exercise an exact publication, retry it, read its sources and page the catalogue
   on the deployed version. Verify one release/digest and unchanged installation
   state; inspect phase/status/duration on any availability failure.
4. Observe production request latency, transient error reasons, build completion,
   memory, swap activity and disk wait. These local runs do not establish a live SLA.
5. Handle the pre-existing Events payload deletion/check race separately before
   claiming a globally green workspace; keep its deterministic diagnostic.
6. For further throughput work, profile repeated contract admission and authority
   calls. A compact, verified collection-evolution index could reduce same-lineage
   reads later; its consistency and refusal guarantees need separate evidence.
