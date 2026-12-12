# Prepare, publish and install a collection

Collection preparation validates source. Publication creates an immutable Repository release. Installation selects a release on a site. These are separate operations with distinct authorization and state.

## Inspect and prepare sources

For a new collection, start with [the complete source example](sources/collection-source.md). `sourceJson` is one serialized object containing `files: [{path, content}]` and optional `assets`; each file's `content` is a string, including JSON files. The tool's string input schema does not describe this nested format.

Before publishing, read `get-connection`. If necessary, use `configure-connection` with a PAT created by the target Repository account. Use `list-namespaces` to inspect its live inventory, or `claim-namespace` to claim an available name. Only active owned namespaces permit publication. The encrypted PAT remains on the server and is never returned by these tools.

Read `get-collection-sources` before changing a previously published collection. Preserve exact dependency and binary asset references from that snapshot. Collections contain reusable resources and examples; create site Pages separately through Content.

Source snapshots are private: `get-collection-sources` requires the configured
Repository account to own the collection's namespace. Installing a collection
exposes its compiled resources, including any `runtime.viewJS`, without granting
access to the original `bloc.ts` files. For example, reading Mossa's sources
requires ownership of the `ulvia` namespace. Unavailable sources do not imply
that third-party collections cannot use JavaScript; follow the
[behavior source format](sources/collection-source.md#optional-javascript-behavior).
A null snapshot means no retained sources were returned; report that condition
instead of treating compiled release data as the original source tree.

Every Bloc has a native root contract. New collections use `ulvia-collection/v2`. Every Bloc has a translated description, one `category`, optional `subcategory` and up to 16 unique `tags`, all collection-local translation keys. Supply a valid one-root `initial.html` beside each Bloc definition; listed Blocs also require a complete `presentation.html`. Bloc definitions no longer contain `categories`, `examples` or `defaultExample`. Author example `definition.json` and `document.html` with explicit preview frames. Page content and mutable site configuration remain site-owned.

For a new or redesigned Bloc, follow [Design a reusable Bloc](bloc-design.md) before preparing sources. It covers the editor contract, visual system, interaction states and examples.
For a reference website, start with [Reproduce an existing site](site-reproduction.md): model recurring responsibilities and ownership before extraction. Editorial portraits, documents, logos and favicons normally remain in Files. Deliberately packaged UI/theme assets serve reusable visuals. Installation does not migrate Pages that still reference older Blocs.

## Make colors reusable

Put literal colors in theme-token defaults and site theme values. Bloc paint styles must consume declared or explicitly imported tokens. Prefer semantic `ulvia/mossa` roles such as `background-surface`, `text-primary`, `primary`, `on-primary`, `border-default`, `focus-ring` and feedback colors when suitable. Import the exact token IDs from a dependency; declaring its collection name alone does not authorize every token. A new role may use a translated token in your collection, exported when other collections should reuse it.

Preparation rejects raw hexadecimal, named/system and functional colors in UI paint, including borders, shadows, gradients, SVG paint and literal fallbacks. Local aliases are followed across selector variants; they cannot hide a palette. Do not redefine theme tokens inside Bloc CSS. Use `var(--ulvia--mossa--primary)` or `color-mix(in srgb, var(--ulvia--mossa--primary) 20%, transparent)` after importing that token. `transparent`, `currentColor`, inheritance/reset keywords and `none` remain available where CSS permits them.

Select finite CSS states rather than writing native paint, `cssText`, style elements, CSS rules or paint attributes from behavior. Owned variables can carry dynamic geometry; variables feeding UI paint require static theme-token-based values. Color-data controls may render their dedicated canvas previews, and intrinsic image colors stay in immutable assets. These static checks are authoring rules, not a JavaScript security sandbox.

For a copied site, map the source palette to semantic roles and change the destination site's theme values. Keep the Bloc reusable across sites. Review light/dark, hover, focus and error contrast after installation. A custom color control should edit a theme value or business color data, not inject raw Bloc styling.

## Animate a Bloc

Declare static local `@keyframes` names in the Bloc's `style.css`, then reference
them with `animation` or `animation-name`. Preparation automatically isolates
each name by the full Bloc identity, including its publisher and collection.
Different Blocs and collections can safely use the same local name. Conditional
keyframes under `@media` and `@supports`, quoted names and vendor-prefixed
animation declarations follow the same rule. Names are case-sensitive.

Every referenced animation must be declared in that Bloc. Referencing another
Bloc's animation or a generated runtime name without a local declaration is
refused. `var()`, `env()` and `attr()` are refused in `animation` and
`animation-name`; keep dynamic parameters in separate properties, such as
`animation-duration: var(--publisher--collection--panel-duration, 1s)`.
The existing theme-token, immutable asset and variable-ownership rules also
apply inside keyframes. Prefer a `prefers-reduced-motion` alternative where
motion is decorative.

## Prepare and correct

Call `prepare-collection` with the complete source snapshot. A successful tool invocation can still return `valid: false`: inspect `diagnostics[].message`, correct the sources and prepare again. Publication needs `valid: true`, a `preparationId`, a `digest` and a reviewed `approvedBrowserRiskDigest`. Retain those exact returned values; do not construct them from source text.

If the diagnostic code is `preparation.quota_exceeded`, inspect the returned
quota, call `list-preparations`, explicitly discard an unneeded preparation by
its returned `preparationId`, then retry. Prefer completed `published` entries
after verifying their remote release and retained sources; preserve work needed
for publication recovery. See [preparation management](overview.md#errors-and-verification).

Compilation does not prove visual quality. Inspect the installed result with a browser when available and report any missing visual or interaction checks.

Inspect `diagnostics` even when `valid` is true. Errors block preparation; warnings report incomplete validation. Entries carry a stable code, severity, message and optional location, related resource IDs and suggestion. `analysis.truncated` means additional validation issues were omitted. Correct the reported issues and prepare again.

Preparation checks HTML structure after expanding collection examples. These diagnostics are transient feedback, not immutable release fields or a new rule applied while reading stored releases.

## Publish the reviewed preparation

Inspect its digest and executable browser-code risk. Call `publish-collection-operation` with the returned `preparationId` and `expectedDigest: digest`. Supply the command's `idempotencyKey` in the SDK call options. Follow `get-publication-operation` with the same preparation, digest and returned `operationId` until `succeeded` or `failed`. An accepted operation is not a published release. The synchronous `publish-collection` capability remains available with its original signature; prefer this durable workflow. Publication creates an immutable `(publisherId, collectionId, version)` release; it does not install it. Use a new version for changed published sources.

After an uncertain response, inspect the available release and retained sources before retrying. Repeating publication of the exact preparation cannot overwrite different bytes at an existing coordinate. Do not change source, version or expected digest merely to retry a lost response. A discarded or cleaned-up preparation must be prepared again. The official Provider bounds their number and cleans preparations older than seven days when preparing new work; preparation storage is not a permanent editing workspace.

## Install or upgrade separately

For a first installation, read `ulvia/cms.installations/list-collection-installations`, then call `install-collection` with that `expectedRevision` and `targets` containing the prepared `repositoryId`, `publisherId`, `collectionId`, `version`, `digest` and `approvedBrowserRiskDigest`. On a revision conflict, reread the installations and review what changed before retrying.

For an existing installation, use `plan-collection-upgrade`. Apply only a reviewed `applicable` plan through `apply-collection-upgrade`, retaining its exact targets and `planDigest`. Pass the command's `idempotencyKey` in the SDK call options, separately from its input. The initial response is an `operationId`: follow `get-operation` until `succeeded` or `failed`. A failed operation exposes `errorCode` and `errorOutput.message`. An accepted handle is not a completed upgrade.

A site edit can invalidate a reviewed plan. Inspect the failure, make a fresh plan and use a new idempotency key for the changed request. Replaying the same request with its original key retrieves the same operation; reusing that key with different input is a conflict.

Read the installed release back. Then get an example through Content `examples.list` and `examples.get`, copy `document.html` into an ordinary Page draft and verify that draft before publication. Collection upgrades switch reusable resources; they never automatically rewrite the Page's authored HTML.

## Publication Preflight And Recovery

Preparation returns `preflight: "complete"` when the configured Repository has
checked the candidate against its authoritative publication history, including
yanked releases. Evolution refusals return `valid: false` with a typed
`collection.publication.*` diagnostic and version guidance. The check does not
publish, upload, install or grant execution authority.

`preflight: "incomplete"` includes a warning. This applies when the Repository
check is unavailable or exceeds its evidence budget: candidate metadata above
8 MiB, more than 64 historical releases, or more than 32 MiB of historical
metadata. An incomplete check is not a compatibility guarantee. Publication
always rechecks current ownership and evolution under the Repository write lock.

An exact publication refused after preparation returns `INVALID_INPUT` with a
safe `publicationCode` and an optional `publicationResource`. Correct the version
or resource identity and prepare again. Technical failures remain unavailable;
they must not be interpreted as version incompatibility.

Build refusals also return `publicationDiagnostic` in synchronous errors and in
`get-publication-operation.errorOutput`:

| Diagnostic code | Next action |
| --- | --- |
| `invalid_sources` | Correct the reported snapshot, definition or asset-set rule, then prepare again. |
| `compilation_failed` | Inspect `issues`: each includes a rule and message, with an authored relative file path when known. Correct that source and prepare again. |
| `validation_failed` | Correct the reported collection/example rule. `attribute` identifies the rejected property when available. |
| `build_mismatch` | Compare `expectedDigest` and `actualDigest`, compiler versions and exact catalogue pins. Identical sources produced a different build; increasing the collection version alone does not fix this. |

Diagnostics contain bounded source feedback, not server paths, stacks or private
credentials. Unknown technical failures remain generic and retryable. An older
Repository may return only its refusal code: retain the reported HTTP phase and
request ID for investigation rather than guessing which source was refused.
The `collection.preflight_incomplete` warning explains whether the history check
was unavailable, returned invalid evidence, or exceeded its evidence budget.

Preparation is a local preview. Publication sends the exact prepared editable
sources and binary assets to the Repository; the CMS does not recompile them on
publish. The Repository rebuilds against its own catalogue and refuses a digest
that differs from the reviewed preparation. It retains verified sources before
making the release visible, so new collection publications no longer have a
separate source-retention stage.

A lost response can still leave `publicationState: "unknown"`. Retry the same
preparation and digest after restoring access. Do not change source or version
merely to resolve uncertainty. Every retry requires current namespace ownership
and the pinned Repository identity. Historical `sources-pending` receipts remain
readable; an explicit retry verifies their sources through the server build.
A failed durable operation is terminal: inspect its error code and use a new
idempotency key for a fresh attempt after correcting the cause.

Preparations expire after seven days, including publication retries. Missing,
altered, foreign-instance and expired preparations refuse before publication.
After expiration, prepare the original exact sources again; an identical
published release remains immutable and its exact replay is idempotent.

## Inspect a preparation visually

After a valid preparation, use `capture-prepared-example` with its exact
`preparationId`, `expectedDigest`, an `exampleId`, a declared `previewId`,
`locale`, `themeMode` and `dependencies`. The dependency array contains explicit
immutable `{ publisherId, collectionId, version, digest }` references for the
complete transitive dependency graph; use an empty array when there are none.
At most 32 dependencies and 64 MiB of combined assets are supported.

The tool rechecks current Repository namespace ownership, preparation expiry,
source integrity, asset digests and dependency compatibility. Dependencies are
read from the configured Repository, without installation or publication.
The renderer uses collection defaults, with no site-specific overrides or live
API data. Scripts run in an isolated worker and remote requests are blocked.

Read the returned `captureId` using Content's `captures.image` in the same
instance and administrator. Inspect the actual PNG and its diagnostics before
claiming visual quality. Images last at most five minutes and can be evicted
earlier. A new preparation needs a new capture; an old image does not validate
new sources. This workflow does not publish or install the candidate.

## Find an asynchronous publication

Use `list-publication-operations` to rediscover your collection publications in
this instance, including failed operations. Follow `nextCursor` until absent.
Each item supplies `operationId`, `preparationId` and `expectedDigest` for
`get-publication-operation`. The list requires current administrator authority
and exposes only the current Provider author's operations, not another author's
history or stored source bodies. Synchronous publications do not create queue
records and therefore do not appear in this list.

Installations `list-operations` lists collection and contract upgrades; it does
not list Authoring publications. A missing operation in that list is not proof
that no publication ran. Read the publication detail to obtain its result or
failure and existing recovery instructions. A failed worker with an `unknown`
publication outcome may have published remotely: follow the returned instructions
using the same preparation and digest, rather than inventing another version.

## Interrupted Repository builds

Retry an interrupted publication with the same `preparationId` and `expectedDigest`.
The host resumes its saved Repository operation, including after a host restart;
a transient status failure does not submit another build. The resumed result
retains that operation's original `added` value. After the publication receipt is
saved, further exact preparation replays return `added: false`.

When the selected error schema declares `repositoryFailure`, inspect its `reason`
(`http`, `timeout`, `network`, `cancelled` or `busy`) and `phase`. Optional `status`,
`durationMs` and `origin` describe the dependency failure without credentials or
upstream response bodies. Keep the error code, recovery identifiers and current
ownership checks authoritative. Status reads retry transient failures within
bounded budgets; they never retry a business refusal. If the saved operation or
upload is no longer available, prepare the exact sources again against the same
Repository and retain the same version. Never edit or repair the saved receipt.

## Change catalogue visibility

`listed` and `hidden` control general catalogue/search visibility. A hidden
component retains its rendering identity and may be used wherever its ordinary
root and slot contracts permit, including `any-component`. Changing visibility
alone is an implementation-metadata change and can use a patch release; it does
not require a new Bloc ID or Page migration. Keep existing examples, translations
and runtime contracts intact when changing only visibility. Authoring wildcard
exports include hidden resources too; use explicit export lists to restrict
dependency imports. Catalogue visibility never grants or removes import authority.

Structural incompatibilities under a stable resource ID still refuse with
`stable_resource`, including across major releases. Read `publicationResource`
and the indicated resource path, inspect the site's `list-site-usage` inventory
filtered by that resource ID, and introduce a replacement identity where required.
Publication cannot enumerate other sites' consumers or waive a stable contract.

## Convert retained v1 sources

Use `convert-collection-sources` with an explicit private `sourceJson`. It returns
an editable v2 snapshot and bounded diagnostics without publishing or installing.
Each classification override is `{ blocId, category, subcategory?, tags? }` in
`classifications`; duplicate and unknown Bloc mappings refuse. A single legacy
category is retained. Multiple memberships require an explicit mapping rather
than an inferred hierarchy. The old default example seeds `initial.html` and,
for listed Blocs, a missing `presentation.html`. Missing defaults refuse instead
of generating empty documents. Existing handwritten documents and usage examples
are preserved. Review seeded presentations, choose a new major collection
version, then prepare and publish through the ordinary workflow. Conversion is
structural; only a successful preparation proves admission.

Native upgrades export Repository source conversion drafts and diagnostics into
private operator migration reports. Published releases, digests and installed
selections remain unchanged. Owners must review and publish new versions; no
collection source is repaired during a read or a restart.
