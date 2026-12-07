# Ulvia MCP retirement — 2026-12-07

The product now exposes agent access through the native HTTP SDK/CLI and PATs.
MCP adapters, mounts, public package exports, dedicated OAuth connection flows,
control lookups and current capability bindings have been removed. Ordinary
password/session login, recovery, PATs and live Gateway authorization remain.
Uploads use the admitted Files HTTP PUT binding rather than a dedicated adapter.
The plugin continues to bootstrap the SDK and its packaged skill.

## Release boundaries

The application target remains `v1.0.26`. Contract versions are independent:

| Contract | Previous | Current |
| --- | --- | --- |
| `ulvia/cms.access` | 1.2.0 | 2.0.0 |
| `ulvia/cms.content` | 1.4.0 | 2.0.0 |
| `ulvia/cms.email-templates` | 1.0.0 | 2.0.0 |
| `ulvia/cms.files` | 1.0.0 | 2.0.0 |
| `ulvia/cms.forms` | 2.0.0 | 3.0.0 |
| `ulvia/cms.hosting` | 1.2.0 | 2.0.0 |
| `ulvia/cms.observability` | 1.0.0 | 2.0.0 |
| `ulvia/cms.authoring` | 1.8.0 | 2.0.0 |
| `ulvia/cms.installations` | 1.9.0 | 2.0.0 |

Binding removal is a consumer-breaking change. Strict evolution checks remain;
the cutover is not presented as a compatible system upgrade. Pure HTTP families
whose published documentation changed receive minor versions. Registry remains
at its unchanged 1.6.0 identity. The official Provider manifest is 2.0.0.

Historical contract bytes and comparisons remain verifiable without granting
implementation support. The runtime excludes exact releases containing retired
bindings or operations. SDK authoring rejects non-HTTP bindings, including raw
JavaScript bypasses of TypeScript types. Historical benchmark report readers also
remain; executable benchmark arms now accept SDK only. The test runner's generic
isolated shell connector is separate from the removed Ulvia protocol adapter.

Replacing an image does not rewrite persisted selections or delete consent or
business records. An unsupported exact selection is refused. Reprovisioning or
an explicitly reviewed migration is a separate operator action. Existing live
instances were not reset, updated or restarted by this task.

## Validation and limits

Evidence is retained locally under `artifacts/remove-mcp-20261207/`:

- Initial and final `bun run check`: 10 passed, zero failed.
- Final `bun run test`: 4,888 passed, 168 skipped, zero failed;
  41,251 assertions across 1,327 files (`test-handoff.txt`).
- Separate performance/documentation TypeScript project passes. Focused HTTP
  error, pagination, ownership and measurement-oracle tests pass. No model calls
  or long performance campaign were run; this work establishes no new speedup.
- Packed SDK installed in Node passes on isolated native Edge/Provider/Mongo.
  It verifies PAT connection, lazy documentation, Page writes, retired endpoints,
  private upload, invalid upload-token refusal without workspace mutation,
  completion and exact signed-download bytes (`sdk-native.txt`).
- Real Forms browser journey: 186 assertions pass after updating the fixture's
  declared dependency to Forms 3.x (`forms-journey-stage39.txt`).
- Explicit Forms Mongo migration: three cases and 36 assertions pass after
  targeting the current exact contract (`forms-migration-stage38.txt`).
- Full `bun run verify` was attempted. Access recovery, publication refusal and
  correction, publication status-outage recovery, image/browser checks and both
  TLS entrypoint journeys pass. The run first exposed the fixture/migration
  issues corrected and replayed above; it is not recorded as a green full run.
- Two acceptance journeys remain blocked before business execution: historical
  binary upgrade and fresh CLI shared-stack browser setup. Docker reports
  `all predefined address pools have been fully subnetted`. Their prerequisite
  failures remain visible; no unrelated networks were pruned. Consequently the
  complete CLI deployment and historical binary cutover are not certified here.

The 182-line Gateway preparation fixture remains cohesive: it deliberately keeps
one synthetic older control pin to test fencing and fallback transport behavior.
It grants no executable support for that pin; an artificial split would obscure
the scenario. No blocking directory-fanout findings remain.

See [agent access](../architecture/agent-access.md) for the current connection,
discovery and execution model.
