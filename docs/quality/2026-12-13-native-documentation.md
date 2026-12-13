# Native documentation read ports — 13 December 2026

The ordinary native host now supplies documentation from native Source selections,
admissions and assets. It no longer needs predecessor selections, API digest
projections or Contract admissions for this port. Full Source-only instance
startup/provisioning and the remaining Installations services remain separate work.

## Runtime and feature boundaries

- `composition/documentation/source.ts` captures one CMS/site, native reader ports
  and asset reader. Metadata loading resolves exact selected Sources and their
  entire verified ancestry. Shared ancestors are loaded once per scope. The
  selected revision and state digest fence both loading and result return.
- The cache retains one immutable description scope, bounded by 128 Sources and
  32 MiB of canonical metadata. One pending load coalesces equal heads and refuses
  another head until completion. The previous cached scope may remain during
  replacement: cached plus pending metadata therefore has a 64 MiB upper bound,
  independently of catalogue/corpus/vector caches. Failed and stale loads release
  capacity and cannot replace the current cache. No TTL reuses mutable authority.
- A warm scope resolution performs one projected native head read; final result
  verification performs another. Cold loading adds one native selection read and
  at most 128 distinct Source metadata reads. Asset reads use the exact native
  Source digest and admitted asset ID. Metadata substitution, missing native state
  and exhausted limits refuse before content is returned.
- The Documentation feature consumes only immutable document/capability metadata,
  with no executable or admission projection. Its existing wire labels remain
  unchanged in this checkpoint; their release digest now identifies the admitted
  Source in the native host. Predecessor transport tests explicitly supply their
  own metadata. The existing predecessor runtime adapter is isolated separately;
  an absent native head cannot select it after native composition.
- Existing corpus limits, digest/length verification, Unicode pagination,
  selection fences, bounded reads/searches and vector lifecycle remain unchanged.
  Documentation continues to grant no execution or actor authority.

## Evidence

- `official/documentation/native.test.ts` verifies three ancestry levels, exact
  digests, warm metadata reuse, a substituted admitted ancestor, missing native
  head, 16 coalesced requests, changing-head refusal and failure capacity release.
  The count limit refuses at 128 metadata reads. Forty real admitted descriptions
  exercise the 32 MiB union limit without reading any document asset. All four
  tests pass with 23 assertions, including the byte case in about 1.6 seconds.
- The Documentation feature and predecessor surface regression run passes 31
  tests with 203 assertions before the two additional resource-limit cases.
  Assertions for moved Installations documentation use its actual
  `discovery/documentation.md` link.
- `tests/integration/gateway/source-docs/ordinary.mongo.test.ts` passes one real
  Mongo/HTTP test with 13 assertions. It deletes predecessor selections after
  composition, searches and reads exact native Source digests, changes native
  grants, preserves authorized direct reads, and refuses anonymous, mismatched
  references, denied search and a foreign CMS. No predecessor selection is recreated.
- A write-free warm direct read measures 403 Mongo reads, zero writes, two Source
  metadata reads and 307,240 response bytes across the actual host's connections.
  The two metadata reads are the native asset's indexed release lookup/verification;
  the warmed scope does not rescan its Source inventory. This is measured current
  cost, not a before/after improvement. Fresh actor checks remain expensive.
- All ten static checks pass in the global verification, including the final
  refusal/bounds additions. Its four native documentation unit tests also pass.
  The global run exposes remaining Installations performance-plan and aggregate
  route-size failures; release acceptance remains blocked pending their correction.
  The ordinary host still opens through its historical assembly; this checkpoint
  does not prove a Source-only cold boot, independent deployment, mTLS or release
  upgrade/rollback/recovery.
