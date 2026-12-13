# Native business identity ports — 13 December 2026

Native Access now receives Core-owned administrator grants and the native Gateway's
identity resolver independently of the predecessor Gateway. Authoring publication
authorization and private Repository account resolution derive from that injected
governance port. These three ports no longer require a Provider installation or
predecessor selection reader.

The runtime binds one private instance database and one exact authority ID. It
captures and binds the alias resolver and grant methods before use. Another
authority returns no identity without consulting storage. The existing private
`providerId` context label and authority-wide v1 alias keys remain unchanged; this
is not a new identity namespace or a translation on normal reads.

The surface prefers explicitly injected governance, Authoring authority and
Repository account resolvers. It derives defaults from governance, with the old
Gateway used only when the predecessor composition explicitly supplies it. The
Repository resolver captures only the read method, without requiring an identity
creation port. Existing domain role CAS, self/last-administrator protection and
current-user lookup remain unchanged.

## Validation and cost

- The affected Access, Authoring and Registry surface regression passes 46 tests
  with 370 assertions across 19 files. Native port tests verify captured methods,
  bound receivers, foreign-authority refusal before IO and preservation of stricter
  explicit runtime ports, without constructing an aggregate Gateway.
- The ordinary native role/identity journey and port test pass two tests with 37
  assertions. It deletes predecessor selections after composition, calls Authoring
  publication queries, creates a member and grants/revokes its administrator role.
  Anonymous access, foreign CMS, stale revisions and self-removal refuse; the
  administrator authority document remains byte-for-byte unchanged on refusal.
  Role state is checked through the native Access Source and after host recreation.
- The earlier affected Events/Installations/Access HTTP regression passes four
  tests with 58 assertions. Static checks pass; final global acceptance is separate.
- A local administrator read remains one authority-document lookup. Alias
  resolution delegates once to the same authority-wide identity store; no Provider
  catalogue or selection lookup, cache or extra persistence operation is added.
  Foreign authorities perform no alias/grant IO. A current Authoring authorization
  still resolves one alias and reads one grant; private Repository account lookup
  resolves one alias. Existing list pagination/loaded-volume tests remain in the
  affected regression. No standalone timing campaign is needed for this port extraction.

## Remaining boundaries

The ordinary instance host still opens through its historical execution assembly.
The test restores its predecessor selection before full recreation; it does not
prove Source-only cold boot. Installations, initialization, collection upgrade and
remaining Core/Edge ports still require conversion. This in-process composition
does not define remote Core governance transport, mTLS or independent Source
deployment. Exact candidate-image upgrade/rollback/recovery and full verification
remain required before publication or deployment.
