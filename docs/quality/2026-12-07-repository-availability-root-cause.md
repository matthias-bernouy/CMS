# Repository availability: server evidence and reproduction — 2026-12-07

## Scope and conclusion

Read-only SSH inspection of `ubuntu@repo.ulvia.fr`, bounded container logs,
filesystem metadata counts and Mongo operation-status projections. No production
publication, installation, retry, configuration, restart or deployment occurred.
Reproduction uses synthetic fixtures in branch `codex/repository-availability`,
based on `4e064dcfd`, in `/home/matthias/.codex/worktrees/repository-availability`.
The original checkout and its unrelated documentation edits remain untouched.

The established failure chain is expensive publication finalization, status reads
serialized behind its ownership fence, incompatible 30/15-second wait budgets,
and a client that abandons tracking on its first failed status poll. Four affected
remote builds actually succeeded after the CMS had reported unavailability.
The exact CPU/storage contribution to their duration has not been profiled.

## Production evidence

The active Edge and Provider report image version 1.0.25, started on 27 November,
with zero restarts and `OOMKilled: false`. Immutable image identities:

- Edge: `sha256:ca5e0c642239db4a2df1f63d6eda22519910525acb88bb926909a674c43e873a`.
- Provider: `sha256:0c78df0edbfc69bdd27639983cf49fbe12b1c3a8c1d8a86d9baa42ca015644eb`.

Deployed source inspection confirms the same relevant namespace, finalization,
history-scan and lock code as the task checkout. Inherited image labels reference
Bun's repository and must not be interpreted as the CmsCore source revision.

All six durable Repository builds created from 21:00 through 23:10 on 6 December
finished successfully. Times below are Paris; durations use persisted creation
and update timestamps, not isolated compiler CPU measurements.

| Build accepted | Duration | Added a new release |
| --- | ---: | --- |
| 21:20:48 | 68.955 s | Yes |
| 21:22:54 | 6.215 s | No: exact replay |
| 21:53:48 | 69.390 s | Yes |
| 22:06:09 | 5.725 s | No: exact replay |
| 22:15:55 | 69.215 s | Yes |
| 22:57:38 | 71.004 s | Yes |

For the four new releases, direct Provider logs show build-status requests ending
with `FilesystemLeaseBusyError` after 30.03–32.29 seconds. On the same request IDs,
the Edge dispatch had already failed at approximately 15 seconds and returned 502.
The operation-status query reads only dates, status and the result's `added`
boolean; publication inputs, private sources and credentials were not extracted.

From 24 November onward, the retained Repository build records contain 77
successes and two `REJECTED` refusals; the maximum success duration is 78.262 s.
This describes the retained remote build inventory, not every client attempt.

The Provider's catalogue request with trace
`15361382-f890-4978-b6a8-28ffe37d05da` completed after **142.798 seconds** with
`AbortError`/503. Its client had already stopped after 10 seconds. Other control
route reads took 6–12 seconds. This establishes broader latency and ineffective
cancellation, but does not attribute every catalogue/search outage to one lock.

## Why finalization and polling interact

[Collection storage](../../packages/features/repository/src/repository/filesystem/artifacts/collections.ts)
constructs its publication history with `listMetadata()` and only then filters by
collection identity. It therefore parses/verifies metadata for unrelated
publishers and collections. The registry constructs a new local collection reader
for finalization, so that reader starts with an empty metadata cache.

At inspection, the production catalogue had 200 collection releases totaling 82,120,939
bytes. Mossa alone accounts for 29 releases and 46,369,144 bytes. These counts
exclude binary assets and private source snapshots. Growth unrelated to a new
publication increases work inside its critical section.

[Build finalization](../../packages/features/repository/src/repository/filesystem/mutations/publicationRegistry.ts)
executes this storage path under Repository and namespace fences. The
[status capability](../../packages/features/repository/src/application/registry/capabilities/builds/publication-build-status.ts)
first runs upload authorization, which acquires the same exclusive namespace
fence. The [lock helper](../../packages/features/repository/src/repository/filesystem/core/lock.ts)
can wait 30 seconds; the Gateway dispatch budget is 15 seconds. The authorization
path does not pass request cancellation into that wait.

[Client polling](../../packages/features/repository/src/repository/publication/transport/build.ts)
allows up to 15 minutes overall but exits on the first failed HTTP status request.
The durable remote build continues independently. Unknown outcome wrapping then
reports `CORE_UNAVAILABLE` to the CMS. Retrying an identical completed release
skips the global publication-history scan, consistent with the shorter replays.
The server comparison establishes correlation; it does not isolate every cost.

The local historical [catalogue index](../../packages/features/repository/src/repository/filesystem/catalogueIndex.ts)
also builds a shared snapshot of all artifact families before ordinary historical
pagination. Its load does not receive the caller signal. Separate latest/lineage
paths exist; their presence does not optimize the historical fallback automatically.

The three Mossa downloads from the original ticket are HTTP 200 on the server.
Their encompassing Cyaxis catalogue invocations hit the 15-second deadline and
cancel the in-flight download. They are not evidence of missing versions.

## Host capacity observations

At inspection the VPS had 7.6 GiB RAM, 2.7 GiB available, and all 4 GiB swap used;
short `vmstat` sampling showed no active swap traffic. The active Provider used
about 1.58 GiB. Several older repository/integration stacks remain running; a
nested Docker service used about 1.84 GiB. Active Edge/Provider containers have no
explicit memory or CPU limits. Disk was 67% full with 24 GiB free.

No OOM, blocked-task or I/O-error entries were returned for 5–7 December. Kernel
logs contain three Bun cgroup OOM kills on 25 November, in containers no longer
identifiable through the current container inventory. They do not prove an OOM
caused the 6 December incidents. No historical CPU/RAM/I/O telemetry was available.
Current swap occupancy alone is not proof of thrashing during an incident.

## Reproduction and validation

Five new characterization cases reproduce current undesirable behavior:

- [History cost](../../packages/features/repository/tests/repository-http/builds/concurrency/history-cost.test.ts):
  0/4/12 unrelated releases cause 1/5/13 metadata reads to publish a new collection.
- [Status deadline](../../packages/features/repository/tests/repository-http/builds/concurrency/status-deadline.test.ts):
  real filesystem namespace fencing blocks status authorization during finalization;
  caller abort does not end the wait, and operation lookup still runs afterward.
- [Polling recovery](../../packages/features/repository/tests/repository-http/builds/concurrency/poll-recovery.test.ts):
  one injected proxy 502 ends client polling, while a real local durable build
  subsequently publishes exact metadata and sources; exact replay adds no release.

Tests use bounded synthetic fixtures and controlled gates, not production load or
production data. They characterize defects rather than assert the desired fixed
behavior; update their expectations when implementing the improvements.
Run `bun test --no-macros packages/features/repository/tests/repository-http/builds/concurrency`.
The focused suite passed 10 tests / 67 assertions, including existing transfer,
execution-lease and bounded-admission checks. Initial `bun run check` passed all
10 gates; formatting touched only the new tests. The full `bun run verify` run
passed its static gates and general suite (4,855 passed, 166 gated skips, zero
failures), then its shared Docker `0.1.0-verify` tags were replaced. The Provider
image built by this task disappeared, Forms OAuth registration returned 404, and
the TLS revision guard correctly rejected the replacement image. These final
acceptance results are not trustworthy evidence for this candidate.
The candidate build and all following acceptance steps were replayed with
`0.1.0-availability-20261207-a1` at revision `4e064dcfd`, replacing shared images
whose labels identified `b3ce01bc7`. Upgrade recovery (250 assertions), Forms (171),
browser smoke (2,499), fresh TLS (18) and restarted TLS (19) passed. The isolated
replay still exited 1: Accounts/Workflows activation received HTTP 409
`REVISION_CONFLICT` at `tests/integration/instance/accounts/journey.test.ts:29`.
No production implementation changed; this separate acceptance failure remains
unresolved. Neither full verification nor the isolated replay is claimed green.

## Prioritized action plan

1. **Reduce finalization work and fence duration.** Read only the target lineage,
   including required yanked history. Reuse bounded immutable verification evidence
   where valid; move expensive checks outside fences and revalidate their evidence
   before visibility. Do not retain all release graphs for a short projection.
   Keep ownership/revocation checks and artifact-last visibility. Acceptance: zero
   unrelated metadata reads, bounded bytes and pending work, operation counts at
   growing catalogue sizes, and cold/warm timing on the same fixtures.
2. **Make status reads independent of long finalization work.** Preserve current
   account/namespace/instance authority checks while shortening their exclusive
   section. Propagate caller cancellation to lock acquisition. Acceptance: status
   remains responsive during a deliberately paused finalization, cancelled reads
   stop promptly, and foreign/revoked/stale actors cannot read or mutate outcomes.
3. **Preserve and reconcile the remote operation handle.** Persist its scoped
   identity before polling. Retry transient status transport failures with bounded
   backoff and an end-to-end budget; distinguish tracking failure from build failure.
   Never retry commands blindly or change source/version to resolve uncertainty.
   Acceptance: lost 502/503/timeout responses recover the same remote build, one
   immutable release and exact retained source digest, including CMS restart.
4. **Bound catalogue work and improve errors.** Prefer paged/latest discovery and
   avoid hydrating irrelevant historical releases. Coordinate the 10-second read,
   15-second dispatch and overall task budgets before considering longer limits.
   Report safe Repository phase/status/duration and cancellation attribution through
   explicitly evolved contracts; do not alter retained schemas implicitly.
5. **Observe and provision the shared host.** Add bounded lock wait/hold and
   metadata-byte diagnostics plus event-loop, memory and disk-latency telemetry.
   Review ownership/dependencies of old stacks, then retire or isolate them with
   an operator-reviewed capacity budget. Verify effective log rotation. Historical peak
   measurements should determine limits; reducing memory blindly risks more OOMs.


`bun run perf --list` confirmed existing measurement IDs including
`authoring.lifecycle.publish-collection.http.cold`,
`authoring.lifecycle.publish-collection.http.concurrent`,
`repository.catalogue-list.http.cold` and
`installations.list-available-collections.mcp.concurrent`. Run these explicitly
when implementing changes; add a synthetic growing-history workload to match the
production shape. Listing scenarios is not a measurement, and the current small
fixtures alone do not establish production-scale performance. No load campaign
was run. Future verification should also use per-task candidate tags and cleanup
ownership, so concurrent worktrees cannot replace each other's test images.
