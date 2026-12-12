# Collections

Collections are immutable, provider-neutral release artifacts. They contribute
Blocs, examples, texts, theme entries and assets to a site. The repository admits
and stores releases; installation projects their resources into Content.

## Authored Layout

```text
collection/
├── definition.json
├── blocs/**/<bloc>/
│   ├── definition.json
│   ├── initial.html
│   ├── presentation.html
│   ├── markup.html
│   ├── style.css
│   ├── bloc.ts
│   ├── settings/definition.json
│   └── runtime/**/*.ts
├── examples/**/<example>/definition.json
├── examples/**/<example>/document.html
├── texts/definitions/**/*.json
├── texts/locales/<locale>/**/*.json
├── translations/<locale>/**/*.json
├── theme/definition.json
├── theme/**/*.json
├── assets/**/*
└── assets/definition.json           # optional resource deprecations
```

Bloc folders may be grouped recursively. Each definition declares its stable
Bloc ID; folder and grouping paths never become identities. Every Bloc uses `markup.html`;
`definition.json.kind` decides whether its native host is retained as a
component or replaced as a server-expanded composition.
`style.css` and `bloc.ts` are optional where the Bloc kind allows them.
New authored collections use `ulvia-collection/v2`. Every Bloc requires a translated
`description`, one `category` translation key and `initial.html`. Optional
`subcategory` and up to 16 unique `tags` are translation keys in the same
collection. Stable identity is `(collectionId, key)`, independent of translated
labels; there is no separate taxonomy registry.

Listed Blocs additionally require `presentation.html`. Hidden Blocs may omit it.
Presentations own their headings, explanations and variants and use ordinary
validated collection markup. They can reuse any explicitly admitted local or
imported Bloc; they do not expand runtime `uses` authority. Initial documents
contain exactly one matching Bloc root. Source definitions contain neither
`presentation` nor `initialDocument`; the compiler embeds the separate files.

Usage examples are independent documents with explicit viewport previews. They
may combine multiple Blocs. Version 2 rejects Bloc `examples`, `defaultExample`
and `categories`. Published v1 releases retain their exact immutable bytes and
versioned reader; conversion creates new authoring sources rather than editing
published artifacts. Captures are generated outside releases.

## Bloc Documents

The following fragments assume collection identity `example/ui`.
Every Bloc declares a native `root` contract. Instances use a native element
with the Bloc identity in `cms-bloc`:

```html
<section cms-bloc="example--ui--hero"></section>
```

The fixed markup, Page-owned defaults and Page documents are all Light DOM.
Nested Blocs use the same representation. Named slots declare exact accepted
Blocs, `any-component`, `plain-text`, or bounded `native-content` profiles.
Cardinality is enforced at every write boundary. Compositions are expanded on
the server and are not accepted by `any-component`.

A retained Bloc may declare a bounded default slot accepting a
`native-element`, such as an input or select enhanced by behavior. Root and
child contracts each declare accepted native tags and constrained native
attributes. This is ordinary slot validation, not a second content mechanism.
See [native video](native-video.md) for video slots, site files and playback responsibilities.

CSS is parsed, checked, and wrapped in
`@scope ([cms-bloc="<id>"]) to (:scope [cms-bloc])` by the build. The lower
boundary prevents a parent Bloc stylesheet from crossing into a nested Bloc.
Shadow DOM selectors and global selectors are rejected. Named markup slots
become Light DOM `part` tokens after projection.

Behavior is optional. When present, `bloc.ts` exports one `mount(root)` function
and returns cleanup when it installs listeners or observers. The build owns
registration with `bloc-runtime.js`; collection code cannot define custom
elements or create Shadow Roots.

Iframe origins and sandbox permissions are exact Bloc capabilities declared in
`definition.json`. Admission checks them against `markup.html` and
example documents, and rejects programmatic iframe creation.
Catalogue entries expose a deterministic browser-risk report and digest.
Install and upgrade requests acknowledge that precise digest; a repository
change to browser authority therefore requires a fresh selection. Collections
with JavaScript remain trusted code in the main document for the MVP.

## Page Grammar

The CMS injects no default Page wrapper. Every non-empty Page root must be an
active installed Bloc on a valid native root. Native elements can appear only
where a Bloc contract owns them. The same grammar validates examples,
defaults, local Page writes, publication, installation and reviewed release switches.

Host attributes are limited to declared settings, admitted native root
attributes and platform binding/placement attributes. Native descendants use
tag-specific policies for semantics, accessibility, URL safety and controlled
forms. Hardcoded user-facing collection copy is rejected in favor of collection
texts.

## Settings, Imports And Exports

Settings are ordered typed items. They define insertion defaults, finite
editor controls and the persisted host-attribute schema. A release may export
exact Blocs, tokens, texts, assets and states. Dependencies import only resources
exported by an exact publisher/collection version constraint. The CLI may
expand authored `"*"` exports into explicit sorted IDs; imports never accept
wildcards.

All local and imported references, cycles, capability requirements and theme
token references are checked before the release becomes visible.

## Assets And SVG

The release command discovers every file below `assets/`. Its normalized
lowercase relative path is its immutable collection-local ID:

```text
assets/icons/check.svg       -> icons/check.svg
assets/fonts/interface.woff2 -> fonts/interface.woff2
```

Assets are not declared in the collection `definition.json`. The optional
`assets/definition.json` is metadata for the scanner itself and accepts only
lifecycle metadata:

```json
{
    "deprecations": {
        "icons/check.svg": { "reason": "icon.deprecation" }
    }
}
```

The scanner derives the media type, byte length and digest. Admission verifies
the exact byte set and recognizable media signatures. A small,
presentation-only SVG is additionally granted the `inline-svg` profile after
its geometry has passed bounded parsing. Active elements, text, external
references, IDs, classes, styles, arbitrary colors and raw XML features are
rejected from that profile.

Authored Page and Bloc HTML never contains SVG geometry. It declares an empty
reference instead:

```html
<svg
    cms-svg="{{ cms.asset.example/ui.icons/check.svg }}"
    role="img"
    aria-label="Completed"
></svg>
```

Decorative icons use `aria-hidden="true"` and no label. The server resolves,
revalidates and expands the immutable SVG before returning HTML; the browser
does not fetch or execute an icon script. Collection-authored references must
use a local asset or an explicitly imported exported asset, and the selected
release must expose the `inline-svg` profile. A site-owned Page may also
reference a canonical same-site `/.cms/call/` URL, but the response must be an
anonymous immutable SVG with a strong ETag.

## Releases And Installation

```bash
bun run infra/images/build.ts build --version 0.1.0-shared-hosting all
bun run ulvia -- configure --domain control.localhost
bun run ulvia -- apply --version 0.1.0-shared-hosting
```

Create sites through Control, then explicitly activate Registry on the chosen
site through native setup. Once the Repository has initialized, validate and store a new authored release:

```bash
bun run ulvia -- release /path/to/new-collection-version
```

`release` assembles, compiles and admits canonical bytes into the local
repository. The source CLI requires an explicit compatible image version on first
apply; the example above uses a locally built candidate. The Repository container serves stored
releases; it never scans authored folders. `dev` is no longer a CLI command.
Releasing or rebuilding locally does not replace the running server images or
an installed collection; installation and upgrade remain explicit actions.
The local release cache and a running Repository catalogue are separate stores.
Use `ulvia push` explicitly to publish locally prepared artifacts to a Repository.
Fresh Repository instances contain system APIs but no collection releases.
Push and pull transfer exact immutable releases and the receiving repository
re-runs admission. Repository collection archival hides one version or an entire
collection, retaining exact downloads during a fixed restoration window before
automatic deletion. Lifecycle administration uses the API, not CLI commands.
See [collection lifecycle](../../packages/features/repository/docs/repository/collection-lifecycle.md).

Installation validates the entire selected dependency graph. Release switches
require a current applicable plan proving compatibility with actual site usage.
Incompatible resource contracts require new IDs; upgrades never rewrite Pages.

## Admission Limits

The principal current limits are 8 MiB for the canonical collection document,
1,024 Blocs, 1,024 assets, 8,192 texts, 128 dependencies, 64 theme
categories and 8,192 theme entries. One asset is limited to 10 MiB and the
release asset total to 50 MiB. Slots, settings, requirements and examples have their own bounded counts.

See [Create A Collection Bloc](authoring.md) for the source contract and
[Validation](validation.md) for the full validation path.

## Release Changes

See [Reviewed Release Upgrades](../architecture/release-upgrades.md) for stable
identities, inventories, explicit target configuration, grants, retention and
interrupted-switch recovery. Upgrades do not transform site-owned Pages.

## Copying Examples Into Pages

Collections do not declare Pages, paths, localized SEO or publication state.
An example is a generic document: one Bloc, a composition or a complete document.
Its translated label and description describe the catalogue entry, not Page SEO.
`previews[].frame` defines the authored viewport. Optional example `controls`
contains at most 16 `{ target, setting }` entries. `target` is the unique HTML
`id` of a local component instance, and `setting` is one of its declared settings.
The viewer derives labels, controls and validation from those declarations.
Controls never expose arbitrary attributes or capability invocations. Each
change renders a fresh validated document; reset restores authored values.
Capture actions remain viewport snapshots, without scripted interaction steps.

`ulvia preview <source> --output <new-directory> --serve` exports both usage
frames and Bloc presentations with one sandboxed explorer. Viewport selection
and reset are shared. Settings rerender through the loopback server; serve the
export through that command when using editable settings. Static HTML retains
its authored state. Every exported frame receives a separate optional PNG.

Administrators browse `ulvia/cms.content/examples.list` for one installed
collection, with an explicit locale and bounded pagination. `examples.get`
returns one generic document without a locale or theme parameter. Its normal
collection text references remain intact. `presentations.get` returns a Bloc document, exact release digest, installation
revision and local `renderPath`. `blocs.catalogue` lists one installed collection
with translated classification labels and stable keys. `examples.list` previews
also supply local `renderPath` URLs. These APIs work on ordinary CMS instances
with installed collections, without Registry. Use those same-site URLs in an
iframe. They are public documentation resources, omit hidden presentations,
carry no-store/noindex headers, and never create Pages. Demo capability query
and mutation bindings are disabled; native form submission is prevented.

These are read operations, independent
of Page creation. An editor may explicitly replace references with literal text
when it wants Page-owned wording.

An editor or AI may reuse this HTML, modify it, or author a document from scratch.
`pages.create` takes optional `content` HTML; omitting it creates an empty draft.
`pages.update` takes ordinary HTML and the current Page `expectedRevision`.
There is no example source field or dedicated copy/import operation.

Stored Pages contain HTML and ordinary resource references, with no example
coordinate, origin or digest. Editing, replacing, upgrading a collection or
removing an example never synchronizes the copy. Live Bloc, asset and text
references still participate in the usual reviewed upgrade checks.

Native setup can explicitly apply a reviewed published recipe and copy its
examples into ordinary Content Pages. Fresh provisioning creates no Pages or
collections, and a collection install/upgrade does not run initialization.
[Instance initialization](../architecture/provider-instance-initialization.md)
is the reference for receipts, scope and interrupted-operation recovery.

### Reusing capability output schemas in authored state

Within an authored collection's state schemas, `$capabilityOutput` can name an
exact admitted `contractId`, `version`, `digest` and `capabilityId`. The collection
build requires that contract in its supplied catalogue and replaces the reference
with an independent copy of the capability output schema. Unknown capabilities,
changed digests and references without a catalogue are rejected. References are
bounded and never remain in a published collection; the admitted schema dialect
and runtime do not resolve references or perform network requests. The official
Provider preview state uses this form to follow its contract without maintaining
a second copy of the output schema.
