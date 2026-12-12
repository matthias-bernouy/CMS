# Unified Sources first pass — validation on 2026-12-11

This records a local development validation, not a production deployment or a
sealed release approval. Branch: `codex/unified-sources`; base commit:
`44a020a7eb79d94602c5449d4d60d7c5e15e53ed` (software 1.0.28).

The executable changes were frozen during final acceptance. The complete patch
before adding this report had SHA-256
`0aae8ba9075dfc45a639958dc986aee5e791e7e29a6a4cbbf36dd0b9270c9844`.
The candidate image tag was
`0.1.0-verify-f6cf83a5-87ac-4a95-8901-4936285e985c`.

The later review corrections and successful aggregate validation are recorded
in the dated follow-up at the end of this report. The initial results below
remain historical evidence for the earlier candidate.

## Results

- Initial workspace `check`: 10 passed. Final workspace `check`: 10 passed.
- Final `verify` unit stage: 5,056 passed, 179 opt-in tests skipped, zero failures;
  43,221 assertions across 1,378 files. Explicit acceptance stages below enabled
  their own browser, Docker and Mongo prerequisites.
- Browser capture/preview/sandbox: 11 passed. Content/observability/template Mongo:
  18 passed. Events, Forms, Workflows and explicit migration Mongo: 40 passed.
- Source Mongo migration: five separate databases, including a disabled instance,
  exact-plan refusal, preserved business bytes and repeated reopening; included
  in the 40-test Mongo stage. Standalone repeat: 52 assertions, 76.90 seconds.
- Native upgrade/crash journeys: three passed, 735 assertions. Actual 1.0.28 CLI
  and images populated a Control and four hosted demo sites through HTTP/browser
  setup. Source migration preserved Pages, accounts/PATs, namespace authority,
  Registry bytes, Forms receipts and files. Paused candidate termination restored
  old binary/data; termination after activation retained new committed writes on
  resume. Stop/start verified all five sites again. The Source journey took
  306.97 seconds including provisioning and injected failures; this is not a
  production downtime estimate.
- Real Control monitoring: passed, 152 assertions. Account/workflow restart:
  passed, 174 assertions. Forms browser/durable recovery: passed, 215 assertions.
- Real publication/refusal/correction/installation: two passed. Shared Edge browser
  journey: passed, 2,980 assertions, including collection publication, site
  isolation, security email, native capture, cold backup/rollback, persisted-state
  restart, two Edge processes and invalidation.
- TLS: fresh and restarted entrypoints passed against real isolated Pebble ACME
  issuance and shared certificate storage; 18 and 19 assertions respectively.

The complete `bun run verify` invocation reached TLS after all preceding stages
passed, then exited nonzero because Docker's predefined address pools were
exhausted **before the TLS fixture could start**. TLS was rerun separately against
that exact candidate image, with a temporary Docker command wrapper allocating
only the fixture's internal `ulvia-acme-*` network from an unused `/24`. Conflict
selection reused `unusedTestSubnets` and excluded existing Docker subnets and host
routes. Both TLS phases and cleanup exited zero. No other project's network,
container, volume or daemon configuration was changed. Thus every acceptance stage
passed, but the original aggregate command's exit status remains a failure.

Local logs: `/tmp/cmscore-source-check-final.log`,
`/tmp/cmscore-source-verify-v4.log`, `/tmp/cmscore-source-tls-final.log`.
The temporary test-network wrapper is under `/tmp/cmscore-source-test-bin/`; it
is not part of the product or repository patch. Default-pool exhaustion remains
an environment prerequisite for unmodified future TLS invocations on this host.

## Review and limits

The [Source architecture](../architecture/sources.md) and
[migration runbook](../development/source-migration.md) describe the public
artifact, private execution projections and exact cold migration boundary.

- The official bootstrap contains 21 Sources and three Workflows. Execution stays
  on the shared host with existing authority IDs and receipts. PostgreSQL, mTLS,
  independent Source processes and per-Source DNS provisioning are not introduced.
- Explicit legacy authoring/transfer tools remain. Normal runtime import and API
  witnesses use Sources, with no silent legacy catalogue fallback. Selected
  external legacy installations require reviewed conversion and otherwise refuse
  migration before writes.
- Input-dependent schema resolution passes signed Gateway tests in Source mode,
  including invalid input, resolver authorization and immutable version seals.
  This does not implement a SQL backend or infer arbitrary SQL strings statically.
- Remote execution inventory cost is one catalogue request per 100 entries plus
  one cold metadata fetch per Source, before exact-parent reads; concurrency four,
  20-second deadline, 512 Sources/32 MiB. Cache: 128 entries/16 MiB. Filesystem page
  tests verify selected metadata only and zero document reads. Mongo whole-catalogue
  pagination still sorts unwound heads and is not claimed to be constant cost.
- File-size advisories were reviewed. The new Mongo Source catalogue (196 lines)
  retains its cohesive immutable storage/CAS/read responsibilities; the private
  image execution repository (185 lines) retains one verified image projection
  boundary. Existing enlarged adapters, including publication and catalogue
  readers, also remain cohesive. No blocking directory-fanout errors remain.
- No production cluster was modified. A release must still be built from reviewed,
  committed sources and receive its exact sealed upgrade proof before publication
  or production deployment.


## Review corrections — 2026-12-12

Two confirmed findings were corrected in the same isolated worktree:

- Official Sources previously advertised a Source identity while the shared host
  returned only its grouped Provider report. Exact Source report selectors now
  survive preview, approval, reconnection, manual refresh, route refresh and local
  shortcuts. The host verifies the installed Source pin, admitted metadata, image
  support and mounted API before reporting the exact Source implementation
  projection. Strict report identity/account/digest validation is retained.
  Pairing separately checks the shared host's exact connection-control API and
  the same Source API, account and instance; it grants no additional authority.
- Publication batches previously depended on input or lexical filename order.
  SemVer ordering now precedes evolution checks, including dependency-driven
  visits. Both reversed `1.2.0`/`1.10.0` batches and real cached `push all` are
  covered; breaking evolution still refuses before any publication write.

The initial `check` and the final aggregate static stage each passed all ten
families. The complete `PATH="/tmp/cmscore-source-test-bin:$PATH" bun run verify`
finished with exit code zero. Its log is
`/tmp/cmscore-source-fixes-verify-v1.log`. The narrowly scoped Docker wrapper
handles ACME fixture subnet allocation on this occupied host; no assertion or
stage was skipped, and no unrelated Docker network was removed.

The frozen code patch, excluding repository documentation, has SHA-256
`e922f2028dc2589b09fc9e79187b2b6e2935931e30c343f0d79ee8af9d60b08b`.
The candidate image tag is
`0.1.0-verify-8b09baa1-986d-4802-8fc2-a8322312ae1e`.

- General tests: 5,059 passed, 180 opt-in tests skipped, zero failures; 43,243
  assertions across 1,379 files. Separate acceptance stages enabled their own
  opt-in prerequisites.
- Browser, Mongo and static performance-plan stages passed. The native Mongo
  phase passed 41 tests, including the five-demo Source migration and the new
  real Registry-to-Content Source connection journey.
- That connection journey imports, connects, pairs, selects, invokes, refreshes
  and reconnects against the actual shared host. Invalid pins, unsupported
  Sources, bad credentials and a second real instance cannot replace the
  approved account; refusal leaves the original installation state unchanged.
- All three native upgrade/refusal/recovery journeys passed, with 735 assertions.
  The actual 1.0.28 migration preserves Control, Registry and four demo sites
  through cold rollback, activation interruption, resumed writes and stop/start.
- Accounts, Forms and publication journeys passed. The two-Edge browser journey
  passed 3,001 assertions, including backup/restore and content invalidation.
  Fresh TLS passed 18 assertions; restarted TLS passed 19 assertions.

The focused correction suite independently passed 42 tests and 229 assertions
(`/tmp/cmscore-source-fixes-focused-v6.log`). Relevant regression paths include
`tests/hosting/bootstrap/sources.mongo.test.ts` and
`tests/authentication/remote-observations.test.ts` under the Provider runtime,
`tests/providers/sources/releases/evolution.test.ts` under Repository,
`tests/repository/push/all.test.ts` under CLI, and Gateway's
`tests/http/node-http.test.ts`.

The 196-line pairing workflow remains cohesive: the added bounded metadata probe
belongs with its reviewed credential/approval transition. The report helper's
extraction leaves eight entries in instance composition, an informational
fanout finding; no blocking directory-fanout error remains. No measurement
campaign or production deployment is claimed.

The separate, provisional [Bloc presentations integration review](2026-12-12-bloc-presentations-integration-review.md)
records the read-only review and future integration requirements. That worktree
was neither changed nor merged. Executable sources were not changed during the
successful aggregate run; the follow-up here only records its evidence.
