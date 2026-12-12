# Bloc documents and collection taxonomy review — 2026-12-11

This change starts from `44a020a7eb79d94602c5449d4d60d7c5e15e53ed` in the isolated
`codex/bloc-presentations` worktree. It changes Core authoring, installation
projections, document delivery and preview tooling. It does not publish a site
or distribution.

## Final contracts

New collection sources use `ulvia-collection/v2`. Every Bloc owns `initial.html`;
listed Blocs additionally own `presentation.html`. Insertion requires exactly
one matching Bloc root. Presentations use ordinary validated collection markup
and can combine admitted resources. Usage examples remain independent documents.
There is no source presentation pointer or global presentation folder.

Classification consists of `category`, optional `subcategory` and up to sixteen
unique `tags`, all collection-local translation keys. Stable keys and localized
labels remain separate. Editor insertion metadata retains the owning collection
and initial document. Rendering projections omit the additional taxonomy data.

Content and Authoring are versioned `2.2.0`; the Provider manifest is `2.4.0`.
The exact previous `2.1.0` contract bytes remain retained and executable through
compatibility validation. Existing collection v1 artifacts keep their immutable
reader and original digest. Missing mandatory v2 fields refuse admission.

## Authority and instance boundaries

`presentations.get` and `blocs.catalogue` require administrator access and read
one explicitly selected installed collection in the current instance. They need
no Registry installation. Presentation results include the release digest,
installation revision and local render path. Example previews expose equivalent
local paths. Catalogue results are bounded to one hundred entries per request.

Public rendering uses `/_content/collection-documents/` and creates no editorial
Pages. Hidden presentations refuse public rendering. Query and mutation bindings
are removed from demonstration markup, including templates; native form submits
are prevented. Existing admitted Bloc behavior remains trusted browser code.
The CLI explorer uses a script-only sandbox and a loopback CSP that blocks
fetch and WebSocket connections. Production delivery retains the ordinary Edge policies.

Tests exercise anonymous and foreign-instance refusals, missing resources,
invalid pagination/locales/settings, encoded paths and unchanged release state.
The raw document API and the public documentation resource have different access
policies intentionally: collection documentation contains no live business query
results.

## Resource and performance review

The document cache is owned by one instance. Its key includes the instance,
installation revision, collection, locale, theme, document identity and settings.
It retains at most eight entries and 32 MiB, with four pending renders. Revision
reads bracket responses; failed loads release their pending slot. A warm request
performs two revision reads and zero release hydrations, verified by call counts.
Cold loading reads each selected dependency once, with at most 32 collections
and 32 MiB of combined metadata and assets. It never inventories unrelated sites.

Bulk CLI presentation export shares graph hydration across its presentations.
Declared setting changes are validated against the original component contract.
Unchanged settings avoid an additional document parse/validation. Each exported
frame has a separate optional PNG. Static exports retain authored values; use
`--serve` for validated setting rerenders. UTF-8 is explicit in iframe documents.

The performance plan has concrete scenarios for all three new capabilities,
including exact document bytes, stale-result rejection, pagination, history,
isolation and invalidation. Static plan/harness verification is separate from
performance measurements; no general measurement campaign was run for this task.

## Upgrade review

Native maintenance scans private source snapshots only for instances explicitly
selecting `ulvia/repository`. It hashes the reviewed inputs, refuses a changed
plan and writes private `collection-source-conversions.ndjson` reports before
metadata changes. It never edits source archives, published artifacts or
collection selections. Uncommitted durable-write temporary files are ignored;
symlinks and unexpected committed coordinates refuse.

A single category converts mechanically. Multiple memberships require an
explicit mapping. Existing handwritten documents and usage examples survive;
missing defaults produce diagnostics rather than empty insertion documents.
Seeded presentations require editorial review. Owners choose a new major
collection version and use ordinary preparation/publication afterward.

The native source-conversion test uses the exact predecessor Provider `2.3.0`
manifest, verifies source-only maintenance, retains its selected contracts and
compares archived bytes before/after restart review. Older system migration
journeys also exercise interruption, rollback and resumed writes.

## Review corrections — 2026-12-12

Source conversion now stops at each owning Bloc definition, preserving nested
`settings/definition.json` bytes instead of parsing that array as another Bloc.
Unit, archive and native maintenance tests cover external settings. Presentation
assets use `../assets` from their single-level directory; regression tests follow
HTML, stylesheet and asset URLs through the installed document handler and compare
the returned bytes. Installation materializes both Bloc documents with the same
defaults and dependency graph as admission. Tests verify successful insertion
and rendering while the stored initial/presentation documents remain unchanged.
The focused suite failed before these fixes and passed all 22 tests afterward.

## Validation

The starting and final static checks each passed all ten check families.
Targeted tests cover v2 parsing, evolution, source conversion, public Content
routing, editor insertion, cache bounds/races, HTTP authorization and the preview
manifest. Chromium verifies settings, reset, viewport changes and accented copy.

The final `bun run verify` completed with exit code zero in this worktree.
It includes all ten static check families, 5,076 passing broad unit tests,
Chromium and packed npm capture journeys, Mongo persistence and native upgrade
maintenance, crash/rollback/restart recovery, account/form/publication journeys,
the two-Edge browser journey and fresh/restart ACME TLS. Static performance
plan and harness checks passed; this does not claim measured performance.
The complete post-review execution log is `/tmp/bloc-presentations-fixes-verify.log`.
The host's default Docker address pools are occupied by unrelated retained
stacks. TLS passed both fresh and restart phases using an explicit internal
`10.254.240.0/24` test subnet. A temporary Docker command wrapper adds that
subnet only to `ulvia-acme-*` fixture creation; all other commands delegate to
`/usr/bin/docker`. No unrelated network was removed and no fixture assertion
was skipped. The successful final run used the same temporary environment adjustment.

Relevant evidence includes the tests under
[document admission and delivery](../../packages/features/repository/tests/collections/admission/documents),
[the interactive browser journey](../../packages/runtimes/ulvia-cli/tests/preview/installed/documents.browser.test.ts),
[instance API transport](../../packages/surfaces/ulvia-provider/tests/capabilities/content/editing/documents.test.ts)
and [native source conversion](../../packages/runtimes/ulvia-provider-server/tests/provider-contracts/native/bootstrap/migrations/system/collections.mongo.test.ts).

The 181-line Content delivery class remains cohesive after adding its injected
route hook; splitting it merely to cross the size threshold would obscure the
URL resolver. Existing larger interface/workspace-plan findings remain guidance.
A distribution publication still requires its own reviewed executable commit,
exact-version build and sealed native upgrade proof.
