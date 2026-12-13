# Source predecessor archive recovery — 13 December 2026

Global verification exposed missing immutable review data after current Forms and
Installations advanced to `3.0.1` and `3.1.0`. The known predecessor recipes still
reference their exact `3.0.0` APIs. Previously, tests found these among current
builds; after the version changes they needed an explicit historical archive.

Both APIs and their document bytes were reconstructed from Git snapshot
`e2a6897da^`. Compilation was allowed to write the archive only after both results
matched the digests already recorded by the predecessor recipes:

- Forms `3.0.0`: `sha256:ed1777a0b3ff050415039cbfe98f530a0ef7006fc0825ad969eb609a4dab2af5`.
- Installations `3.0.0`: `sha256:f8f2e4bb50bd2f95b417bf5c04683b9b13b1fbb7c8a9b622e4fef4689d910ef1`.

The canonical snapshots were appended to `compatibility/archived/source-epoch.json`,
which is review/build data. `supportedRetained` does not import this archive and
`compileRetainedFeatures()` remains empty. No current catalogue fallback,
implementation alias, startup reader or business-data repair was introduced.
The predecessor fixture now retains its exact one Forms document and eight
Installations documents independently of current document paths/content.

The scoped real Mongo regression passes 11 tests with 385 assertions across six
files in about 242 seconds. It includes the five isolated demo migrations,
Source application crash/resume/refusals, whole-cluster interrupted application,
historical system plans and selected Repository source export/reopening. The
archive/current-release unit regression also passes; it checks exact reviewed
identities and absence of historical execution aliases.

The asset snapshot remains one atomic generated JSON document at 192 physical
lines; splitting a single predecessor asset map would add no responsibility.
Evidence logs are under `artifacts/source-refactor-2026-12-13/source-predecessor-*`.
These are real metadata/storage journeys, not the exact candidate-image CLI
upgrade, cold rollback or post-traffic recovery proof. Global acceptance remains
blocked by unfinished native Installations performance scenarios, old publication
fixtures and the aggregate route-size limit. Source-only cold boot and the
remaining runtime gates are not complete.
