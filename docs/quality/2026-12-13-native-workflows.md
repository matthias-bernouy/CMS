# Native Workflows runtime checkpoint — 2026-12-13

This intermediate review covers Workflows on an ordinary instance with native
Source selections. Full Source-only provisioning/startup, retained predecessor
Workflow plan/run migration, independent processes, mTLS and exact-image release
qualification remain pending. No distribution or deployment is qualified here.

## Execution and authority

The native instance branch resolves capabilities, declarations, schema resolvers
and execution targets through native Source routes and pins. Workflow steps run
under their retained administrator after a current Access inspection; arbitrary
steps do not acquire a fabricated machine dependency. Events discovery and
subscription mutations use the Workflows Source's declared machine dependencies
through the Gateway. The predecessor composer shares storage and worker lifecycle
with this branch, retaining its explicit predecessor ports until host cutover.

Workflow management now supplies its exact input to the authority port. The native
runtime verifies current realm/Source/installation context, the authority alias and
live administrator, plus the same-Core private acceptance witness. The same witness
binds actual Events delivery to its input, service actor, trace and causal metadata.
Only hashes are retained. The witness binds one verified receiver context weakly;
a second context cannot consume the same live dispatch. Expired completion cannot
remove a newer entry with the same request ID. A Source-owned forward key cannot
manufacture an administrator operation or a Core Events delivery.
This witness is process-local; splitting the runtimes needs authenticated Core
peer authority rather than exposing the witness over HTTP.

Active reception derives the consumer installation from verified native claims.
It does not require the predecessor `connectionId`. The event declaration's exact
ID, digest, owner and type remain pinned across compatible producer release updates;
the producer release version alone does not invalidate an unchanged declaration.
Changed digests still refuse before inbox/run writes. Native operation polling
requires exact recorded native scope, API pin, installation, account, runtime and
capability. Remote endpoints cannot borrow the colocated queue even when code,
account and stable runtime identities match. It never infers native provenance
from a predecessor record.

Event declarations have a per-runtime immutable metadata cache: 32 entries,
4 MiB including keys, four globally pending loads, one current selection epoch.
Keys bind the complete tenant/selection head, concrete and requested Source,
approval authority digest, installation and event. Epoch changes clear entries;
old pending fills cannot populate a new generation. Failed loads release capacity
and remain retryable. Every lookup resolves/fences current native routes before
and after metadata IO. This does not cache grants, actor inspection or readiness.
It avoids repeated `sources.resolve` commands and their audit/quota writes during
workflow health checks. Subscription reconciliation compares the full persisted
configuration and revision; lost acknowledgements and completed removals do not
repeat mutations.

## Evidence

- `bun run check`: ten checks passed at the checkpoint baseline and after native
  wiring, cache and queue-reader changes. The final rerun also covers review fixes.
- `workflows-native-domain.log`: 48 passed, 219 assertions; eleven optional Mongo
  cases were run in the separate enabled suite. Tests include native receiver
  coordinates, unchanged declaration/release evolution, strict changed-digest
  refusal, cache entries/bytes/pending bounds, epoch changes, failed-load cleanup,
  status/report expiry and exact native operation provenance with captured pins.
- `workflows-native-mongo-isolated.log`: 36 passed, 441 assertions across
  21 files, 151.35 seconds, explicit process exit zero. Bun `--parallel=2` uses
  isolated per-file workers. Includes ordinary Content/Access/Events, retained
  Event recipient migration, Installations, Workflows Mongo durability, native
  queue receiver/worker recreation, expiry and recovery. A preceding shared-process
  run produced a green assertion summary but ended with SIGTERM; another stalled
  between files. The stopped-writer refusal case also passes alone with exit zero.
  The isolated run is the retained complete command evidence.
- `workflows-native-authority-review.log`: eleven focused tests passed with
  63 assertions, including provenance tampering before witness consumption,
  duplicate receiver contexts, expiry/reuse cleanup and native queue scope.
- `workflows-native-authority-http.log`: the final real-HTTP rerun passes three
  journeys with 68 assertions after that authority review: native Installations,
  native Workflows and interrupted/resumed retained Event migration.
- `tests/integration/gateway/source-workflows/ordinary.mongo.test.ts`: real Mongo
  and HTTP, 29 assertions. It deletes the predecessor selection document after
  composition; publishes and executes a Content-writing workflow; subscribes via
  Events; accepts an actual Event delivery and executes its workflow; reconciles
  subscription retries/removal; recreates the host and reads the retained result.
  Requests signed with the real Workflows forward key cannot create a definition
  or forge a delivery, and leave the corresponding business records absent.
- A warm `runs.get` measured 487 Mongo reads, zero writes, zero Source catalogue
  reads, 371,810 reply bytes and six Source HTTP requests. Fresh authority checks
  dominate this cost; no authentication TTL cache was introduced. This is a
  bounded local fixture sample, not a deployment latency or performance budget.

Logs live under ignored `artifacts/source-refactor-2026-12-13/`. The cohesive
230-line HTTP journey intentionally retains one full isolated fixture lifecycle.
The predecessor composer shrank to 239 lines; the existing large instance host
still requires separation during the pending normal-startup cutover. No full
current `verify`, performance campaign or native release upgrade proof is claimed.
