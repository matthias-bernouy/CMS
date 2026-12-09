# @bernouy/ulvia-provider

Provider-facing HTTP surface for the official `ulvia/cms.*` contracts and explicitly
enabled `ulvia/repository`. It serves authenticated runtime reports and exact
admitted bindings, with feature-owned business operations injected through ports.

## Public API

| Export | Purpose |
| --- | --- |
| `.` | Surface, dispatch registry, operation executor and dependency contracts. |
| `./capabilities` | Official registration helpers. |
| `./build` | `compileOfficialFeatures` and `compileOfficialManifest`. |
| `./sdk/node` | Connected Provider logging adapter with an injected client. |

See [package.json](package.json) for exact exports. The surface chooses no storage,
reads no environment and starts no listener. Login/logout return semantic effects;
Edge owns browser cookie policy. Domain errors stay feature-owned and official
HTTP localization stays here.

## Implementation references

- [Inventory](src/capabilities/features/inventory.ts): complete implementations
  and separately published protocol templates. `provider.cms-instances` has no
  executable discovery claim; admitted metadata alone cannot mount it.
- [SDK release workflow](../../../docs/development/sdk-releases.md): generated
  contracts, manifest and exact supported pins.
- [Runtime attachment](../../../docs/development/sdk-runtime.md): verified shipped
  metadata, selected service ports, durable operation adapters and replay authority.
- [Provider HTTP](../../../docs/development/provider-http.md): validated envelopes,
  binary streams, session effects and failure presentation.
- [Provider connections](../../../docs/providers/connections.md): signed return-channel pairing.
- [AGENTS.md](AGENTS.md): surface ownership and registration invariants.
