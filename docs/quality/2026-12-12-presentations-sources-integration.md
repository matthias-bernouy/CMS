# Bloc presentations and Sources integration — 2026-12-12

Status: local integration and real-backup replay completed. Every functional stage reported zero failed tests. The outer execution-wrapper termination is recorded below. This report does not authorize publication or production deployment.

## Integrated inputs

The isolated checkout is `/home/matthias/.codex/worktrees/integrate-presentations-v1.0.28/CmsCore`, branch `codex/integrate-presentations-v1.0.28`.

- Target `v1.0.28`: `c8c780ae3587230c6e6314e859e5908a4df4afe5`, including unified Sources.
- Bloc presentations/taxonomy input: `5cb582cde3aa053bab5a945db0d0d55544d80535`, frozen from the original worktree without modifying its files or index. Its patch SHA-256 is `b670f910a136e995216712f529bb9f85b79f6d510ef89c4c3dbf8494f2ae9946`.
- Previously validated real-backup corrections: patch SHA-256 `0340f52d5148ec1546e0159e52b7cdc69b04cbb797c8e18cb648542d48022a2c`. Mossa remains a separate local collection artifact; no prefabricated collection is added to Core.

The eleven textual conflicts were resolved in the integration checkout. A blob-level parity check preserves 114 presentations-only paths and 253 Sources-only paths exactly; the remaining changes are the explicitly reviewed integration adjustments. The `v1.0.28`, presentations and rehearsal worktrees remain unchanged.

## Resulting behavior

Collection v2 authors Bloc insertion and presentation documents beside each Bloc, declares collection taxonomy with category/subcategory/tag keys, and retains independent usage examples. Installed document delivery and CLI previews use the shared renderer and interactive frame/settings system. Collection v1 remains an explicit immutable reader.

The combined SDK inventory produces Content and Authoring APIs 2.2.0 and their canonical Sources. The private execution host stays in the Source epoch at version 3.0.0. Current API identities, official bootstrap artifacts and execution support are regenerated together; the old grouped Provider version is not copied over the Source epoch. Historical admissions remain metadata rather than executable aliases.

Maintenance combines `unified-sources-v1` and `collection-documents-v2`, retaining applicable HTTP/Forms migrations. One reviewed digest binds system, Forms and collection-source inputs. The CLI accepts all explicit migration kinds. Registry source conversion runs before system mutation, exports drafts into the private migration directory, and preserves archived sources, published releases, installed collections and Pages. Subsequent export review uses the explicitly persisted Source epoch.

The two real-backup Core corrections are included: preview admission retains abstract API ancestors through verified Source projections, and internal Installations consumers require the executable v3 API. Authority and negative-grant checks remain active.

## Integration-specific evidence

The native 1.0.28 journey now authors, publishes and installs a real v1 collection through the predecessor APIs. It publishes a Page using that Bloc, retains exact release/source bytes, then checks the v2 conversion export after activation, interrupted activation recovery and a complete restart. The journey retains the existing four additional hosted sites, credentials, PATs, public Registry bytes, receipts and rollback checks.

The combined Mongo migration test verifies both migration identifiers, stale-plan refusal before export, unchanged source archives, explicit Source system state after conversion and exclusion of unselected Registry archives.

The Source migration fixture retains real public assets compiled from predecessor commit `44a020a7eb79d94602c5449d4d60d7c5e15e53ed` in `migrations/sources/predecessor-assets.json`. Current documentation must never supply bytes for historical metadata. Normal asset admission still checks the exact declared sizes and digests.

## Security and cost review

- The Source preview change accepts only verified execution projections and preserves lineage, coordinate and digest checks. Abstract metadata does not create implementation claims or execution grants.
- Offline conversion scans only registered instances selecting Registry and writes new conversion exports. Input digests are rechecked before writes; runtime state and immutable release/source bytes are preserved. The archive scan is sequential and bounded by source-tree/snapshot limits; review plus application reads archive inputs four times, without retaining every snapshot in memory.
- The installed-document handler remains instance-owned and keys by site, installation revision, collection, locale, theme, document kind/ID and settings. Limits are eight entries, 32 MiB retained output, four pending loads and at most 32 hydrated collections/32 MiB input per load. Failed loads release pending capacity.
- `documents/delivery/cache.test.ts` verifies two `store.revision` calls and zero `readInstalled` calls on a warm response, bounded eviction/concurrency, retry after failed loads and revision-change refusal. These are port-level operation counts, not a claim of two underlying Mongo commands. Identity, asset bounds, settings and malformed-request tests remain active.
- The new capability performance recipes check foreign sessions, cross-instance reads, invalid locale/settings, pagination and refusal without state changes. Full performance measurement is separate from functional verification.

## Validation

Raw task evidence is under `/tmp/ulvia-integrate-presentations-v1.0.28/`. Complete real-data replay evidence is kept separately under `/tmp/ulvia-real-upgrade-rehearsal/merged-v1.0.28/`, with private backups and credentials confined to the authorized laboratory root.

- Frozen dependency installation: passed.
- Initial `bun run check` on the unmodified target: passed, ten checks.
- Merged static checks and formatting: passed.
- Full verification log: 5,114 broad tests passed, 183 environment-gated tests skipped, zero failures; 12 capture-browser tests, 46 Mongo tests, seven maintenance presentation tests and the static performance plan passed.
- Native upgrade group: three tests, 809 assertions passed, including the combined Sources/collection conversion journey. Accounts, Forms and both HTTP SDK publication journeys passed.
- Two-Edge hosting browser journey: passed, 5,129 assertions. TLS/Pebble ACME passed fresh activation (18 assertions) and restart (19 assertions).
- The execution wrapper returned signal 15 / code 143 after the final TLS output, without any failed stage or test in the log. This is not recorded as an observed overall command exit 0. The complete final TLS runner, including cleanup, was independently rerun and returned 0.
- The maintenance observer now distinguishes only ECONNRESET/ECONNREFUSED during proxy handoff; real-socket regression tests retain HTTP assertion failures and require an observed valid maintenance response. A historical fixture folder name was corrected to its actual declared Bloc ID; no admission rule was changed.
- Real-backup merged replay: completed with exit 0 for all nine registered instances, using actual 1.0.25 cold checkpoints with the previously reviewed local Mossa 1.20.0 compatibility candidate.
- Both installations passed native plan/apply, exact cold rollback (172 Repository collections plus 495 CMS collections), old-runtime reopening, a second plan/apply, final activation and a complete stop/start. The real saved technical credentials, scoped Installations v3 reports, invalid-token refusals and instance identity checks passed for all nine instances.
- The Core phase preserved 611 existing collections exactly; changes to the remaining existing collections were confined to the intended system metadata. Public Page statuses/response lengths and the sampled published fallback Page matched the prior baseline after activation and restart.
- Four canonical published releases and all 117 referenced asset hashes matched the previous rehearsal exactly, before and after restart.
- Only Registry archives were exported: 232 conversion drafts, 221 valid conversion results and 11 requiring author review. The latter report 50 missing initial documents and three ambiguous category mappings. No diagnostics were truncated. Conversion validity is not a new release admission: every draft still requires an explicit new version and normal preparation/publication. No draft was automatically installed or published.
- All containers/networks belonging to the real-data replay were stopped/removed; immutable checkpoints, upgraded copies and private evidence remain under the authorized laboratory root.

The final candidate images are `0.1.0-verify-47616777-4238-4c04-aaa4-395f0c3a8127`: Provider `sha256:002a245ce12635f09a9bc3aaf45b4af5e1fd1dfc9cddfb45ce1d214e90f70a77`, Edge `sha256:9a09e98dae28bc507d771e1fd0bf6ce6d64322c1f5cefc07e5ecce73e4c7a8c4`. They carry base revision c8c780; the reviewed integration patch is preserved separately. This is not a sealed versioned publication receipt.

No production service, DNS record, release or account was changed. The restored historical bootstrap password was already obsolete in the prior rehearsal; no account was reset. Current human login on these backups is not claimed. Fresh native account/PAT journeys and actual saved instance technical credentials were exercised.

No separate timing/performance campaign was run for this merge. The static plan (323 executors, 1,634 scenarios), harness checks and explicit operation-count/cache-bound tests passed. These are functional/bounded-work proofs, not production latency measurements or a regression reference.

Existing file-size guidance remains in cohesive parser/validation and installed-repository facades, and the fixture keeps process lifecycle ownership together. No directory-fanout error is accepted. The initial checker and final verification static stage both passed all ten checks.
