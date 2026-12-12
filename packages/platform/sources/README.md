# @bernouy/ulvia-sources

Platform-owned Source descriptions, schema validation, HTTP bindings, immutable
admission, connection policy and execution models. This package has no CMS feature,
storage adapter, environment reader or listener.

| Export | Responsibility |
| --- | --- |
| `.` | Source admission, exact lineage, canonical digests and hostname ownership. |
| `./assembly` | Explicit assembly of official Source descriptions. |
| `./language` | Capability definitions and retained API descriptor engines. |
| `./language/schema` | Bounded schemas, value validation and output projection. |
| `./language/bindings` | HTTP plans and scalar codecs. |
| `./language/compatibility` | Versions and directional API compatibility. |
| `./language/protocol` | Strict I-JSON, identities, immutable values and canonical bytes. |
| `./runtime` | Strict native installation/report state, readiness and exact selection/authority planning. |
| `./execution` | Verified execution views and retained connection/implementation metadata. |
| `./execution/installations` | Installation/report models, validation and readiness. |
| `./execution/selections` | Exact selections, grants and dependency validation. |

Publication, mutation workflows and persistence belong to Repository. Admission
does not install a Source, grant execution or prove that a runtime implements it.
Hosts supply trusted identities, credentials, adapters and runtime support.

Retained protocol fixtures under `fixtures/` preserve exact historical bytes for
explicit migration tests. Current execution descriptors are still being replaced
by Source-native models; see the [implementation gates](../../../docs/development/source-refactor.md).

Source fixture examples are limited to 8 MiB per asset and 64 MiB combined;
verified documents retain their separate 128 KiB/4 MiB limits. These example
bounds do not narrow streamed business binary schemas. Native admission captures
mutable asset buffers synchronously, with count and byte checks before copying.

A Source with an exact parent may declare `capabilities: []` and inherit its API.
Root descriptions must still declare capabilities or events. Re-reading retains
exact owners and pins; inherited declarations cannot be redefined. This does not
loosen the retained historical Contract parser's empty-declaration rule.

The native runtime state API separates Source approval, host authority, CMS
instance/site scope, remote account and remote runtime audience. Reports may only
observe that exact target; they cannot add permissions or approvals. These pure
validators are not yet the normal Gateway/store path. The refactor gates track
adapter replacement and actual predecessor upgrade evidence separately.

Native dependency records and delegation `allow` selectors use `sourceId`.
Contract coordinates and mixed old/new selector fields are rejected, including
in code-owned Source runtime artifact claims. Private execution bridges translate
coordinates explicitly; they do not add a reader alias or an independent release.

`planSourceSelections` reviews a complete instance/site graph using exact Source
pins and explicit current availability/grant evidence. It resolves ancestor API
aliases without artifact projections, rejects ambiguity, validates dependencies
and bounds machine/delegated authority. It does not choose versions, mutate
installations, probe providers or grant user roles. Normal Gateway/store wiring
remains a separate refactor gate.
