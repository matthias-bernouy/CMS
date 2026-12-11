# Archive and restore collections

Collection administration uses the Repository API, independently of instance
installation. Archiving never uninstalls an instance's collection or deletes its
Pages. Remote consumers are not a complete usage inventory: permanent deletion
can prevent future exact downloads by those consumers.

Read `get-collection-archive-state` with `publisherId`, `collectionId` and the
current `namespaceRevision`. Only the namespace owner can read or mutate this
state. The result includes a lifecycle `revision`, collection status, retention
days and a bounded page of version statuses. Supply `version` for one version,
or paginate using the returned cursor and unchanged filters. A changed lifecycle
revision invalidates the cursor.

Use `archive-collection-version` or `archive-collection` with the same coordinate,
current `expectedRevision` and a nonempty `reason`. Version operations additionally
require `version`. The target leaves catalogue/search/recipe discovery and new
installation discovery immediately. Exact release and asset downloads remain
available during retention. New publication to an archived collection is refused.

The default retention is 30 days. Each archive fixes its own `purgeAfter`; repeated
archiving cannot extend it. `restore-collection-version` and `restore-collection`
require the current revisions and work before that deadline. Restore the whole
collection before changing one of its versions. Whole-collection restoration
preserves versions archived separately beforehand.

After the deadline, automatic maintenance rechecks retained publication
dependencies, including exact bootstrap includes. Blocking publications or
incomplete dependency evidence retain the bytes and populate `blockers`. Reads
are observational; they never run a purge. A purge switches visibility before
replayable file cleanup. Once purging starts, restoration is refused. Sealed compatibility projections retain the resource contracts needed for future
publication checks, without markup, scripts, styles, translations or text values.
Deleted version identities remain reserved and cannot be republished, even with the
original bytes. A deleted whole collection remains reserved as well.

Permanent cleanup removes release documents, editable source snapshots, recipe
projections and release-owned asset directories. Instance-installed copies are
separate and remain installed. Repository capabilities for immutable publication
and non-collection yank metadata retain their existing behavior. CLI `yank` and
`restore` commands are unavailable; use the API for lifecycle administration.
