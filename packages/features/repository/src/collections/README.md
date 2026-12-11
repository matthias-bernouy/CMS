# Collection APIs

`@bernouy/repository/collections` owns strict release parsing, immutable bundle
admission and resource validation. Build, site installation and Content projection
use separate exports; [package.json](../../package.json)
is the authoritative export map.

## Admit an immutable bundle

```ts
import { admitCollectionRelease } from "@bernouy/repository/collections";

const admission = await admitCollectionRelease(document, assetBytes, {
    contracts: releaseCatalogue,
});
```

`document`, `assetBytes` and `releaseCatalogue` are caller-supplied values.
`parseCollectionRelease`/`parseCollectionReleaseJson` return independent deeply
frozen data. Admission additionally verifies the exact asset byte set and
capability witnesses, returning canonical JSON, digest and immutable Blob
snapshots. Mutable buffers are captured before asynchronous hashing; caller
objects are not frozen.

`CollectionLimits` independently bounds each resource family and its schema,
markup, asset and dependency budgets. Import/export lists use the bounds for
their selected kind. Locale tags normalize with `Intl.getCanonicalLocales`;
metadata translation fallback is distinct from site content-text overrides.

Admission checks artifacts, not Page authorization or arbitrary JavaScript
safety. Collection behavior remains trusted same-origin code. Runtime installation
pins exact releases and rechecks capability requirements; neither a published
example nor an admitted recipe creates a live Page by itself.

## Reference

| Subject | Maintained guide |
| --- | --- |
| Source tree, release fields, assets, exports/imports and limits | [Collections](../../../../../docs/blocs/collections.md) |
| Roots, slots, settings, scoped CSS and behavior | [Bloc authoring](../../../../../docs/blocs/authoring.md) |
| Reusable insertion documents and local captures | [Examples](../../../../../docs/blocs/examples.md) |
| Locale values and metadata | [Texts](../../../../../docs/blocs/texts.md) |
| Tokens, modes and fonts | [Theming](../../../../../docs/blocs/theming.md) |
| Admission and diagnostics | [Validation](../../../../../docs/blocs/validation.md) |
| Explicit recipe planning and initialization | [Instance initialization](../../../../../docs/architecture/provider-instance-initialization.md) |
| Publication and exact reviewed switches | [Release upgrades](../../../../../docs/architecture/release-upgrades.md) |

The [test fixture](../../fixtures/collections/v1/README.md) exercises admission
without a running Provider. The official Installations API exposes
`uninstall-collection` and `uninstall-contract`, with current revisions and
complete authoritative usage checks. See [uninstallation](../../docs/installations/uninstallation.md).
Repository archiving and delayed deletion are separate operations; see
[collection lifecycle](../../docs/repository/collection-lifecycle.md).
