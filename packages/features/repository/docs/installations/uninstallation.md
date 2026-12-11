# Uninstall instance resources

`uninstall-collection` removes one installed collection. `uninstall-contract`
removes one contract selection, retaining its Provider installation and the
immutable contract release. Neither command modifies the Repository or deletes
Pages, local Blocs or other user content.

Read the current collection or contract selection revision before invoking the
command with its resource ID and `expectedRevision`. Administrator access is
required. `IN_USE` returns bounded blocking locations and a total issue count.
Missing authoritative usage evidence also blocks removal. Remove or replace the
references, then read the current revision and retry. Native control contracts
cannot be removed through ordinary instance administration.

Removal uses the site's maintenance fence and a durable exact intent. Repeat the
same resource ID and revision to recover an uncertain result. An unrelated state
change refuses with `REVISION_CONFLICT`. Collection removals can also resume via
the existing collection-upgrade recovery API; contract removals use contract
upgrade recovery. A completed response includes the resulting revision.
