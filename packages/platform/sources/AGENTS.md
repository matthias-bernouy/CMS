# @bernouy/ulvia-sources

Source releases are the single published description of capabilities, connection
policy and outbound requirements. They contain no executable code or credentials.

- Depend only on Platform and Foundation packages.
- Keep source identity, API identity, installation authority and runtime readiness distinct.
- Own schema/binding engines in `src/language/` and installation, selection and
  connection engines in `src/execution/`. Keep their declared subpaths adapter-light.
- Historical execution descriptors are transitional internal models, not an
  alternative Source publication. Their removal is tracked in the Source refactor plan.
- Preserve exact parent pins, canonical bytes, assets, immutable digests and limits.
- Cluster hostnames derive from the complete source identity. Never normalize dots
  and hyphens into an ambiguous ownership name or accept another source's cluster name.
- External HTTPS origins remain supported. An address never grants authority.
- Historical conversion belongs to an explicit maintenance operation, never parsing.

- `./runtime` introduces strict native installation/report state. Keep Source pins,
  host-owned authority, CMS instance/site scope and remote runtime/account identity
  distinct. A report never grants approval. Normal readers reject predecessor
  aliases and missing mandatory fields; adapters and migration wiring remain
  tracked acceptance work, not an implicit conversion in these parsers.
