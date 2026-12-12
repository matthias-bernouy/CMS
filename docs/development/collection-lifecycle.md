# Collection lifecycle maintenance

The Provider runtime composes `FilesystemCollectionLifecycle` for explicitly
enabled Repository instances. `ULVIA_REPOSITORY_ARCHIVE_RETENTION_DAYS` accepts
1–3650 days, defaulting to 30. A configuration change affects only subsequent
archives; each existing deadline is persisted. Agent-facing API semantics live
in [collection lifecycle](../../packages/features/repository/docs/repository/collection-lifecycle.md).

An owner mutation holds current namespace ownership and the Repository write
lock. Reads return revision-bound pages of at most 100 version states. State
records contain at most 10,000 archived/deleted version identities and 16 MiB.
Whole-collection restoration removes only its collection archive, preserving
independent version archives.

Before publishing a new release, the filesystem adapter refuses archived or
deleted target identities. Purge preserves sealed compatibility projections
without implementations, markup, styles, translations or text values. Publication
history validates these alongside surviving releases; missing required evidence
refuses publication rather than weakening compatibility checks.

The runtime checks persistent work hints on startup and every minute. Instance
discovery also probes work hints so idle Repository instances reopen after
restart. One tick examines at most 25 collection hints and cleans at most 25
versions per collection. A dependency analysis reads metadata only, at most
30,000 directory entries, 10,000 documents and 64 MiB plus one admission-sized
document before refusal.
An unavailable or over-budget inventory blocks deletion.

The Repository write lock serializes publication, restoration and purge. A
durable `purging` state hides exact reads before file deletion. Repeated cleanup
removes release markers, source snapshots, recipe projections and release-owned
asset directories, then records `deleted`. Work hints precede archive visibility;
orphan hints are harmless and cleaned during maintenance. Shutdown drains the
purger and closes its directory cursor before disposing storage dependencies.

Contract uninstallation also reads projected workflow plan/run/event metadata,
including interrupted publications.
Each analysis reads at most 10,000 workflow rows and 16 MiB, with event definitions
resolved in batches of 256. Cursors use batches of 50 and close on every exit.
Site maintenance fences publication and execution changes while committing a
removal. Instance-installed artifacts are separate from Repository storage.

Natural removal retries locate immutable receipts with at most 32 indexed reads.
A cancelled preparation stays terminal when queried or resumed; a new explicit
uninstall can prepare another attempt at the same resource revision. Completed
and uncertain applying attempts retain their exact receipt identity. Repeated
preparation races beyond this bound refuse with `REVISION_CONFLICT`; a new
resource revision starts a new attempt chain.

## Collection document source conversion

Native release maintenance scans source archives only in instances explicitly
selecting `ulvia/repository`. It streams a review hash over bounded snapshots,
refuses a changed review, and writes `collection-source-conversions.ndjson` in
the private upgrade export directory before metadata changes. Each row identifies
the instance, original source path/hash, release digest, conversion diagnostics
and a v2 authoring snapshot when mechanical conversion succeeds. Ambiguous
classification is reported for owner review. Immutable source archives and
release artifacts remain unchanged, so restarting never silently converts them.
The report is private: it contains authored source. Conversion does not publish,
install, select a version or expand capability authority.

Public same-site document delivery uses a per-instance cache bounded to eight
entries, 32 MiB and four pending renders. Keys include installation revision,
collection, locale, theme, document identity and settings; revision reads bracket
every request. A warm resource request reads the revision twice and hydrates no
release. Cold rendering loads only the selected dependency graph (at most 32
collections and 32 MiB of assets). Failures clear pending entries. Collection
changes invalidate reuse through the installation revision. Resources use the
reserved `/_content/collection-documents/` prefix and the ordinary Edge security
headers; never loosen global frame or script policies for this route.
