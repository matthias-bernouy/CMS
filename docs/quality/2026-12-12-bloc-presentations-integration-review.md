# Bloc presentations: read-only integration review — 2026-12-12

Reviewed worktree: `/home/matthias/.codex/worktrees/bloc-presentations/CmsCore`,
branch `codex/bloc-presentations`, based on
`44a020a7eb79d94602c5449d4d60d7c5e15e53ed`.
The reviewed working-tree patch contains 131 changed paths. Its SHA-256 is
`4b1d8427f85a3ee42bf027a3ed212ea4b93189bd4055464577a91c93109b877b`.
A later recheck found only an update to that branch's quality report; the
reviewed executable code was unchanged (full patch hash
`b670f910a136e995216712f529bb9f85b79f6d510ef89c4c3dbf8494f2ae9946`).
This is a provisional snapshot review of work owned by another task. No files,
index entries, commits or generated assets in that worktree were changed, and
nothing was integrated into unified-sources.

## Findings and evidence

No additional blocking correctness finding was confirmed in the reviewed paths.
The review covered v2 document admission, v1 conversion and immutable source
archives, installed rendering and dependency hydration, settings controls,
instance/revision cache boundaries, Content administration and maintenance
composition. This does not certify the unfinished branch or its eventual merge.

A focused independent run passed 45 tests and 216 assertions across 14 files:
`packages/features/repository/tests/collections/admission/documents` and
`packages/surfaces/ulvia-provider/tests/capabilities/content/editing/documents.test.ts`.
The log is `/tmp/bloc-presentations-review-tests-v2.log`.
The temporary Bun configuration disabled the workspace preload, whose normal
behavior rebuilds Content browser assets. The initial attempt was refused by
the read-only filesystem before any asset write. The successful focused run
used existing built runtime assets; it is not a full verification or a fresh
browser build of that branch.

## Required integration work

- Keep canonical public Sources. Regenerate Content and Authoring Sources from
  the combined SDK feature inventory, including the new presentation, catalogue
  and source-conversion capabilities. Recompute exact Source/API/private-host
  identities and their support matrix together. Do not copy the other branch's
  grouped Provider version over the unified Source epoch.
- Compose `collection-documents-v2` export review with `unified-sources-v1` in
  `maintenance/release.ts`, `forms/plan.ts`, `maintenance/upgrade.ts` and the CLI
  maintenance client. Preserve both reviewed-input digests, crash recovery and
  refusal-before-write guarantees. Conversion exports are new authoring drafts;
  they must not rewrite installed collections, archived sources or releases.
- Preserve the explicit v1 collection reader. It is an independent immutable
  collection protocol, not an implicit legacy contract/provider catalogue import.
- Merge Repository export-map and search projections carefully: the other branch
  moves installed HTTP delivery and rendering exports while unified-sources adds
  Source catalogue projections. Both dependency directions must survive.
- Regenerate official bootstrap artifacts and compatibility evidence from the
  combined state. Old exact executable API support must stay explicit; retained
  metadata alone is not executable support.

There are 15 directly overlapping changed paths, including the workspace plan,
Repository package metadata and instructions, catalogue search, maintenance,
Provider definition and official-bootstrap tests. Non-overlapping files also
carry semantic coupling through capability digests and Source admission.

After the other task finishes, review its final patch again, integrate in an
isolated worktree, then rerun full verification. The combined native journey must
start from the real predecessor, preserve several sites and Registry archives,
export collection conversions, perform the Source switch, and exercise rollback,
restart and recovery. No production deployment is authorized by this review.
