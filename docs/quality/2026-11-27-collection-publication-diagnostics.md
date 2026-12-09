# Collection publication diagnostics — 2026-11-27

## Scope

Collection publication now preserves bounded source and build refusals through
Repository HTTP, durable build status, CMS authoring and durable publication
status. Expected refusals distinguish invalid snapshots, compilation failures,
collection validation and reviewed/rebuilt digest mismatches. Known source
feedback identifies its relative file and rule where available. Unexpected
compiler and filesystem exceptions remain technical failures; private causes
are not serialized into capability results.

Adjacent authoring fixes preserve expected connection, preparation and namespace
messages, keep Repository unavailability retryable, explain incomplete preflight
checks, report invalid JSON files, and distinguish invalid TypeScript from a
missing `mount(root)` export. Final admission uses the same bounded validation
feedback before any release/source write.

`ulvia/cms.authoring` advances to 1.6.0, `ulvia/repository` to 1.5.0 and
`ulvia/primary-provider` to 1.16.0. Generated runtime metadata remains untracked.
The two preceding exact contract releases join the retention inventory. All 31
previous retention entries remain unchanged as decoded immutable snapshots.

## Retained execution

The SDK previously rejected additive error-output evolution when attaching an
explicit retained executor. It now verifies projected error-output compatibility
and sensitivity, while preserving exact error codes, retry policy, access and
bindings. Runtime execution validates the original and host-formatted payloads
against the current error schema before projecting and validating the selected
historical schema. Current handlers retain their original validation count.

An older selected Authoring contract can retain the useful bounded text
explanation, including the first source path/rule when it fits, once the receiver
transmits a recognized diagnostic. The receiving Repository must explicitly
select 1.5.0 to transmit the new fields; Authoring 1.6.0 exposes the complete
structured result to its caller. A retained Repository contract may project the
fields out even after image replacement. Publishing catalogue metadata alone
does not switch a running instance. No implicit upgrade or state repair occurs.

## Cyaxis evidence and remaining diagnosis

The private `cyaxis-agency/vitrine@4.1.0` snapshot supplied with the incident was
not added to Git. It rebuilds to
`sha256:c0e47481d9b40f1b9af51743167e57ddef45fecd6b02803d1d163aa6c0a0ebf2`
both with the task checkout and in the locally available Provider 1.0.25 image
(Bun 1.4.5). Local publication of 4.0.0 followed by 4.1.0 succeeds.
The final checkout also reproduces the exact prepared source digest
`sha256:f978b1316f33320bb9e9f4084af5a3c1f28b793e7d60267a0e1810e683715dca`.

The public Repository identity matches
`instance:cbf06385-87f9-4fe4-8885-ed255562d212`. A bounded read retrieved 64 public
historical metadata documents, 13,059,389 bytes total, with four simultaneous
requests at most. Every downloaded digest verified. The current parser accepts
all 64 documents and their publication history accepts the candidate offline.
No collection assets were downloaded for this inspection.

These observations do not identify the historical production refusal or prove
the production server's running build/catalogue state. The recorded Cyaxis
operation remains an opaque `INVALID_INPUT`; its Repository journal records
`REJECTED` without a cause. No production publication, installation, source
change, version change or deployment was attempted by this task.

### Follow-up: receiving compiler refusal reproduced

A subsequent diagnostic preparation on the connected Repository instance, using
the unchanged private 4.1.0 snapshot, returned `valid: false` and
`collection.invalid` at `$.blocs[cyaxis-hagency--vitrine--hero-video]`:

```text
Invalid fixedContent: <div> contains invalid content: <div> contains invalid content: <div> contains invalid content: <div> contains invalid content: native <video> is not part of the platform authoring policy
```

This is a new observation of the receiving compiler, not a recovered cause from
the original operation. Repository authoring preparation and publication builds
use the same collection source compiler. The deployed receiver rejects native
video even though the Cyaxis preparation and the local 1.0.25 image accept this
exact snapshot. The rejection concerns markup admission, before media playback;
it is not evidence of an MP4 codec or file-access failure.

After explicit user authorization for the additional private-source comparison,
the same remote preparation capability accepted the unchanged 4.0.0 snapshot
with its expected digest
`sha256:3b6fdf1a96fca901ff60a28d25d5f57a91d07f29e5dd26754ca67aefef3b4af8`.
Its only diagnostic was the incomplete-history warning. The temporary control
preparation `1b549480-c249-47c3-b6db-74b6f9bde179` was discarded successfully;
the rejected 4.1.0 probe returned no preparation identity. Neither probe published
or installed a release. The local 1.0.24 image also refuses to compile the 4.1.0
snapshot, whereas 1.0.25 reproduces the prepared digest; this comparison does not
establish the deployed receiver's exact image version.

Native video support is implemented by commit `629f542016d141368e84d39983c865efe3f92856`.
The receiving runtime needs that implementation deployed, followed by another
preparation of the exact 4.1.0 source to verify its digest before publication.
Deploying the new diagnostics additionally requires the explicit contract
selections described above. No receiving-runtime deployment was performed.

## End-to-end acceptance

`tests/integration/instance/publication/journey.docker.test.ts` uses real Edge,
Provider, Repository, MongoDB, browser OAuth and MCP in disposable containers.
A test-only preload makes one receiver refuse a CSS rule for one exact fixture
collection. It does not alter production validation or manufacture a successful
publication. The corrected source uses the ordinary compiler and persistence.

The journey checks a valid preparation followed by synchronous and asynchronous
refusals with the same file/rule diagnostic, absent private release sources and
unchanged installation state. Correcting the source without changing its version
produces a new reviewed digest, publishes retained sources, installs that exact
release and verifies the installed state with a separate read. The observed run
passed 92 assertions. This is a scripted protocol journey, not a blind autonomous
language-model evaluation, and not a reproduction of the Cyaxis root cause.

## Security and cost

The task adds no network or persistence operations to successful publication.
The digest-mismatch branch hashes the bounded reviewed canonical JSON once.
Source-location reconstruction scans the already bounded snapshot only after a
validation failure. Source bytes, collection identities, compiled outputs,
namespace ownership fences and publication ordering are unchanged.

Diagnostics retain at most three issues and 3,072 UTF-8 bytes. The first text
context is bounded to 256 UTF-8 bytes; the existing 4,096-byte/depth-8/100-ms HTTP
error budget remains intact. Tests cover multibyte text, malformed diagnostics,
unsafe paths, unknown codes, generic technical failures, actor/instance isolation,
refusal without release/source mutation and exact corrected retries.

The metadata-source loader remains cohesive at slightly over 180 lines; the SDK
compatibility checker remains cohesive above the 150-line target. The retained
snapshot inventory is immutable generated data. No artificial split was added
for these size advisories, and directory fanout must remain free of errors.

## Validation

- Initial and final `bun run check`: ten gates passed, no directory-fanout errors.
- Complete `bun run verify`: exit 0. The general suite passed 4,815 tests and
  42,741 assertions, with 166 gated skips and zero failures. Explicit native
  image publication, browser capture, real Mongo, performance-plan/harness,
  historical crash-upgrade, Accounts and Forms journeys also passed.
- The full browser stack journey passed 2,443 assertions. Fresh and restarted
  TLS journeys passed 18 and 19 assertions respectively.
- Focused contract/runtime/authoring regressions: 200 tests, 1,013 assertions.
- Final JSON filename-context copy was adjusted after the general stage and
  tested separately through admitted Authoring HTTP responses: the complete
  focused sweep passed 99 tests and 315 assertions. This was a message-only
  adjustment; build, digest, authorization and mutation behavior did not change.
  Its tests use package-local composition; the post-adjustment workspace check
  also passed all ten gates without widening any TypeScript project boundary.
- The explicit real MCP receiver-refusal journey passed on the final candidate
  images: one test, 92 assertions. It is gated out of the general suite and was
  run separately with `ULVIA_RUN_PUBLICATION_DIAGNOSTICS=1` and exact candidate
  Edge/Provider image references.
- `git diff HEAD --check`: clean. The pre-existing documentation changes in the
  original checkout were not modified by this task.
