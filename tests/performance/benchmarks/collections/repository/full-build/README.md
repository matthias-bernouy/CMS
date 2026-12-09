# Complete incident build replay

This supplementary diagnostic rebuilds `cyaxis-agency/general-blocs@0.2.0`
from its exact retained editable sources, through a disposable Edge, Provider,
MongoDB, ordinary publisher account, PAT, upload, durable build and status API.
It checks the published digest, private retained source hash and exact retry.
The real case contains 29 Blocs, 29 examples, 12 TypeScript modules and no assets.

Inputs require explicit operator authorization. They are deliberately absent
from Git. The runner never reads from or publishes to a production endpoint.
Place these approved inputs in one private, ignored directory:

- `general-blocs-0.2.0.snapshot.json`: the private retained source envelope.
- `general-blocs-0.2.0.release.json`: the corresponding public compiled release.
- `published-history-before-0.2.0.tar.gz`: published metadata selected by file
  modification time before 2026-12-06 21:57:38 UTC, excluding the candidate.

`fixture.ts` pins all three input hashes before starting containers. The archive
contains 198 releases / 81,770,878 bytes; it contains no other private source,
account, secret or site data. Historical asset bytes are unnecessary for this
metadata-history path. The shared harness also has its own tiny probe collection.
Historical restoration happens outside timing, after ordinary empty-site setup.
Application readers have not read this history; filesystem pages may be warm.

Run from the checkout whose client/runtime behavior is being measured, using
images built from that same revision. Copy only this diagnostic code to an
isolated baseline checkout when comparing; keep approved inputs in their original
private directory and pass its absolute path.

```bash
bun run --no-macros tests/performance/benchmarks/collections/repository/full-build/run.ts \
  <provider-image> <edge-image> <private-input-directory> <report-json> [provider-memory-gib]
```

Each invocation creates and removes its own stack. Both revisions use Provider
2 CPU / 2 GiB by default, Edge 1 CPU / 1 GiB and Mongo 2 CPU / 4 GiB, with no
container swap. The optional final argument permits a separate 4 GiB Provider
comparison profile; apply it to both revisions and report it separately from
2 GiB capacity failures. Capture cgroup peak/events and exit state before cleanup.
Setup is excluded from reported client/build duration. Use serial invocations;
repeat each revision with fresh containers, and retain image IDs and labels.
Do not treat a shared development workstation as a production latency reference.

The preload records no source, token, body or error message. It measures the
remote build boundary, time before finalization, namespace wait, finalization,
contract catalogue calls, history/storage, metadata calls/returned canonical bytes,
actual TypeScript bundling calls, process CPU, sampled RSS and event-loop delay.
Nested phase timers overlap and must not be added together. The pre-finalization
phase includes materialization, source compilation/admission and execution fencing;
TypeScript bundling alone is not the complete source compiler. RSS includes worker
threads and may miss peaks between samples; it is not a host capacity forecast.

A client error does not stop the diagnostic from observing remote completion.
The report records client success separately from verified server publication.
It subsequently pulls the release, verifies exact private sources by hash and
retries the same envelope. A completed measurement is not a claim that the old
client behaved correctly. Failures still write the available report and clean up.

For the complete CMS workflow, run `sdk.ts` with the same four arguments. It adds
real browser session login and PAT authentication, configured authoring, source preparation and preflight, durable
SDK publication and status polling. It checks exact source/digest preservation,
receipt replay without another remote build and unchanged site installations.
Preparation and publication durations are recorded separately. It is intentionally
not mixed into the matched Registry-client before/after comparison.
