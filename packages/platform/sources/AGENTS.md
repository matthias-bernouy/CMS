# @bernouy/ulvia-sources

Source releases are the single published description of capabilities, connection
policy and outbound requirements. They contain no executable code or credentials.

- Depend only on Platform and Foundation packages.
- Keep source identity, API identity, installation authority and runtime readiness distinct.
- Reuse the contract schema/binding engine and provider admission engine through
  declared exports. Their projections are execution data, never separate source publications.
- Preserve exact parent pins, canonical bytes, assets, immutable digests and limits.
- Cluster hostnames derive from the complete source identity. Never normalize dots
  and hyphens into an ambiguous ownership name or accept another source's cluster name.
- External HTTPS origins remain supported. An address never grants authority.
- Historical conversion belongs to an explicit maintenance operation, never parsing.
