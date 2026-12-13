# Native Source administration checkpoint — 2026-12-13

This intermediate review covers native Installations administration. It does not
qualify the complete Source refactor or a release image. Normal startup still
composes predecessor execution resources; removing that dependency is pending.

## Behavior and authority

Installations 3.1.0 adds five capabilities: `sources.installations.list`,
`sources.installations.get`, `sources.installations.set-status`,
`sources.selections.get` and `sources.selections.replace`. They operate on native
Source installation and selection stores, with explicit scoped coordinates and
revision CAS. Metadata responses omit credentials, configuration and full reports.
No read creates missing state. Status changes do not silently repair selections.

The runtime requires a live CMS administrator, a verified native SDK context and
an exact invocation accepted privately by the dispatching Core. Knowing a Source's
forward HMAC key cannot manufacture that acceptance. The private in-process witness
binds the request ID, tenant, exact target, authority digest, binding, actor and input
hash. Its lifetime ends with transport completion or failure, with a maximum of
30 seconds, 64 concurrent entries and 256 KiB of retained metadata. No raw business
input or credential is retained. It adds no database reads. This is not a remote
pairing protocol or mTLS and cannot simply be exported when runtimes split.

Administrator checks run before and after reads, and immediately before mutation
CAS after asynchronous store preparation. The runtime binds writes to the existing
site write fence. Access, Installations and the plan's critical hosting/monitoring
Sources cannot be disabled, redirected or deprived of their management permissions.
Revocation is terminal. Multiple-document checks are not a database transaction.

A successful command can itself change the selection revision. After dispatch,
a stale route now triggers fresh authorization against the exact original target
pin; changed targets, denials, membership, approvals or origins still refuse with
an unknown command outcome. Queries retain their original selection fence.
Delegation leases/proofs retain their independent unchanged checks. No transport
retry or new delegation is created by this completion check. The ordinary path
adds no route IO; only a stale command completion performs another resolution.

## Evidence

- `bun run check`: ten checks passed before changes and after this checkpoint.
- `installations-regressions.log`: 56 tests passed, 446 assertions. Sixteen optional
  Mongo cases were skipped in that invocation and run separately below.
- `installations-storage.log`: 33 tests passed, 366 assertions with Mongo enabled,
  including approval/status/revocation, concurrent revision CAS, two-read bounded
  pages, oversized-record refusal and explicit migration isolation.
- `tests/integration/gateway/source-installations/ordinary.mongo.test.ts`: real
  Mongo plus ordinary HTTP, one journey passed with 20 assertions. It exercises
  pagination/cursor ownership, critical selection refusal without a head change,
  an effective capability denial, successful selection completion, a forged
  administrator request signed with the actual forward key, status CAS and full
  host recreation preserving the selection denial and disabled installation.
- Administration domain tests revoke the actor during preparation and verify no
  installation/selection write. Witness tests cover exact input/actor/tenant pins,
  failure/expiry cleanup and pending capacity. Gateway completion tests cover
  changed account/approval, disabled installation, lost actor authority and denial;
  the existing delegation and binary cancellation suites also pass.

Logs live under the ignored `artifacts/source-refactor-2026-12-13/` directory.
The 196-line HTTP test keeps one complete destructive fixture lifecycle together;
the existing large composition host needs separation during the pending cutover.
No performance measurement campaign, independent-process proof, exact-image upgrade
proof, full current `verify`, deployment or publication is claimed here.
