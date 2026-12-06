# Agent feedback corrections — 2026-12-06

## Scope and releases

This change addresses collection installation refusal classification, publication
operation discovery and Page indexing access through the official HTTP and MCP
bindings. It does not change collection source transport or establish a 250 KB
MCP limit. No production deployment or site mutation was performed.

The official releases advance to Content 1.4.0, Authoring 1.7.0, Installations
1.8.0 and Provider manifest 1.17.0. The preceding exact contract releases are
retained unchanged; all 33 earlier retention entries are unchanged. Directional
compatibility tests verify valid consumer-compatible minor evolution. Instances
must explicitly select the new releases to discover the new capabilities.

## Collection refusals

`CollectionInstallationError` carries bounded semantic reasons and safe resource
references. Missing dependencies, version mismatches, unavailable exports,
missing resources, cycles, collisions and duplicate targets become nonretryable
`INVALID_INPUT`. An already installed collection uses `INVALID_STATE` when the
capability declares it. Actual revision failures retain `REVISION_CONFLICT`.
The plural installation command now participates in the same classifier.
English and French messages give a corrective action without serializing the
private diagnostic or stack. Existing retained schemas receive their original
projection rather than incompatible new fields.

Direct dependencies are validated before cycle traversal so an indirect missing
dependency produces the same reason in either target order. The cycle path is
bounded to 32 entries with an explicit truncation flag. Both the observed-state
revision check and final compare-and-set remain in place. A concurrent write is
preserved and refused rather than overwritten.

Evidence: `packages/surfaces/ulvia-provider/tests/execution/installations/collections/refusals/`
covers both command names, missing/version/export/resource failures, reversed
and duplicate targets, a long resource identifier, a 40-node cycle, an indirect
missing dependency, true conflicts and an interleaved write. Refused mutations
leave installation state unchanged. Validation scans the same bounded dependency
graph and adds no persistence calls.

## Publication discovery

`ulvia/cms.authoring/list-publication-operations` is exposed as HTTP
`QUERY /publication-operations` and MCP
`authoring_list_publication_operations`. It lists the current author's queued,
running, succeeded and failed publications in the current instance and Provider.
The existing Installations `list-operations` remains an upgrade history with its
closed output contract; its documentation and description now say so.

Each publication summary returns the exact operation, preparation and digest
references needed by `get-publication-operation`, timestamps, status and optional
error code. It does not expose stored source, worker context, credentials or
operation results. Even an invalid preparation reference accepted and later
refused by the worker remains discoverable exactly as submitted. Malformed
persisted reference types fail closed rather than being coerced or repaired.
Publication retries and recovery continue to use the existing exact references
and idempotency workflow.

The current administrator and signed-author checks precede storage access. Mongo
filters instance, contract, capability, Provider and subject before pagination.
A compound index supports descending operation IDs. A projected find reads at
most limit + 1 records, with default 20 and maximum 100; no count or full-result
read is added. The memory implementation applies the same filters and order.

Evidence: `packages/surfaces/ulvia-provider/tests/capabilities/authoring/publication/history*.test.ts`
covers pagination, all statuses, actor/Provider/instance separation, revoked and
missing authority, malformed requests, exact detail lookup and corrupt records.
`packages/runtimes/ulvia-provider-server/tests/stores/operations/publication-history.test.ts`
checks the adapter query, projection, bounds and index.

A separate real MongoDB run seeded 330 records, including 30 owned publications
and newer foreign records carrying private 8 KiB payloads. Three 10-item pages
returned all and only the owned records, without duplicates. Each page used one
find. Explain reported 11 documents and 11 keys examined for the 10-item page
plus lookahead; the maximum observed serialized reply was 3,634 bytes. Containers were
removed after the run. These are operation/volume observations, not latency or
throughput measurements.

The new structured fields are declared only on the collection errors that can
return them. A release regression test round-trips every current official
admission and the complete official manifest through the real Gateway route
codec. The representative Installations route is 930,097 characters against the
existing 1,048,576-character ceiling. This catches aggregate admission-size
regressions beyond canonical contract size; no Gateway bound was increased.

## Page indexing

`ulvia/cms.content/pages.update-indexing` is exposed as HTTP
`POST /pages/update-indexing` and MCP `content_pages_update_indexing`. It requires
administrator access, Page ID, current expected revision and a real boolean.
`pages.get` exposes effective `enabled`, stored-policy `configured` and dynamic
entity presence through `dynamic`. Reading an absent policy does not persist a
default. The mutation changes only `indexing.enabled`, preserving dynamic entity
configuration, Page content, localized SEO, routes and publication.

An observed revision check before merging and the repository's final CAS protect
against stale writes and a guessed future revision. Existing mutation revision
fencing and Edge invalidation are reused; the new command is in the purge policy.
The facade performs one Page read and one update call on success, without a new
external service call.

Disabled published Pages remain accessible and emit `noindex,follow`. Freshly
generated sitemaps exclude their static and dynamically discovered URLs and
language variants. Persisted sitemap snapshots reflect the change after their
existing refresh operation; this change adds no background refresh scheduler.
The policy asks compliant search crawlers not to index; it does not restrict
access or instantly remove existing search results.

Evidence: `packages/features/content/tests/pages/indexing/` covers effective and
stored policies, memory/Mongo repository behavior, preservation, validation,
stale/future revisions, concurrent changes, public HTML and sitemap snapshots.
`packages/surfaces/ulvia-provider/tests/capabilities/content/site-pages/indexing.test.ts`
covers HTTP/MCP behavior, unauthorized actors, cross-instance requests, foreign
Page IDs and refusal without state changes.

## Validation and limits

- Task baseline at `b3ce01bc7d3c` in the isolated task worktree:
  `bun run check`, ten gates passed.
- Final `bun run format`: no remaining fixes; `git diff --check` passed.
- Final complete `bun run verify`: exit 0. Its static check passed all ten gates;
  the general suite passed 4,850 tests and 43,460 assertions, with 166 gated skips
  and no failures. Explicit native publication, collection/capture browser,
  Content integration and real Mongo groups passed.
- Static performance plan: 316 executors, 2,369 scenarios, no missing definitions
  or budgets. Compatibility/harness checks passed with measuredPerformance false.
- Historical crash-upgrade: 250 assertions; Accounts and Forms journeys passed.
  The full browser deployment/restart/two-Edge journey passed 2,485 assertions.
  Fresh and restarted TLS journeys passed 18 and 19 assertions respectively.
- A separate final-image startup regression reproduced the previously failing
  fresh Control setup through the real Gateway and passed eleven assertions.

The performance plan includes both new capabilities with binding, authorization,
invalid-input, pagination and invalidation cases. Its unit and static checks do
not claim measured production performance. No long performance measurement
campaign was run. The two operation-store classes remain cohesive at 192 and
188 lines after review; their shared lifecycle is clearer together. Existing
large declarative inventories and cache policy remain intact. Directory fanout
must contain no blocking error.
