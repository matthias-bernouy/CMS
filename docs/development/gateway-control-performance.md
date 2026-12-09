# Gateway control representations and native invocation

The current Installations 2.0.1 contract exposes HTTP control capabilities. Edge
negotiates an explicit supported pin from the authenticated runtime report. Pins
containing retired transports are not executable in the new runtime; archived
contract bytes remain available only for verification and upgrade diagnostics.

`gateway.route.snapshot` returns current route metadata with immutable admitted
contract/manifest definitions referenced by SHA-256 of their complete serialized
representation. The canonical release alone is insufficient: compiled bindings
and property order must also remain exact. `gateway.route.get` keeps its original
representation. This is an admitted capability, not a private transport.

One tenant control client retains at most 128 definitions and 8 MiB of accounted
source/graph storage. It validates definition hashes and kinds, freezes decoded
definitions, and leases advertised references until response consumption or
failure. Definitions that cannot fit remain transient for that response. Failed
loads never enter the cache. Mutable routes, grants, status and credentials do not
enter this immutable cache. The original full-route 1 MiB admission ceiling and
512 KiB route-cache ceiling remain enforced without serializing the whole graph.
The existing live dispatch checks still fence execution.

`gateway.command.prepare` combines current identity resolution, durable audit
start and command preparation in one admitted call. Business execution still
passes through the Gateway, and the terminal audit remains separate.

Capability discovery uses the authenticated, bounded native catalogue. SDK calls
resolve an admitted HTTP binding and still pass through live Gateway authorization.
The SDK can batch independent calls and transform results locally; this does not
grant authority or skip revision checks.

Run `bun run verify` for protocol, compatibility, authority and static performance
coverage checks. Real latency measurements remain separate under `bun run perf`;
select exact scenarios with repeated `--scenario` flags. Record release/inventory
identities and identical workload parameters for comparisons. Removing a transport
changes the scenario inventory and cannot count as an exact-inventory speedup.
