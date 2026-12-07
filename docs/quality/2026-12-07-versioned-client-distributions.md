# Versioned SDK and plugin distributions — 2026-12-07

The release argument now drives the server CLI, SDK/CLI and existing Ulvia
OpenAI/Codex plugin. The plugin's source metadata is a versionless template;
both generated manifests and the embedded SDK receive the requested version.
Contract versions and internal workspace package versions remain independent.

`build --version <version>` now creates SDK and plugin archives under that
version's `sdk/` and `plugins/` directories. The existing CLI receipt binds their
names, versions and SHA-256 values along with images and the catalogue. A receipt
without these required fields must be rebuilt. No fallback to experimental
versions or personal artifact caches is used.

The SDK tarball contains the exact plugin archive. The plugin includes the SDK
runtime, types and guides, excluding the enclosing archive, so packaging is not
recursive. Saved profiles and credentials remain outside both distributions.

`publish` preflights both official npm packages before runtime writes. Runtime
publication uses preparation tags for both; catalogue publication requires both
exact npm versions before proceeding. After catalogue success, both packages'
channels are promoted with the existing integrity, no-downgrade and lost-reply
confirmation checks. Two promotions are resumable, not atomic. Publication
consumes sealed archives without rebuilding them.

Plugin directory submission and updates to installed plugins remain separate.
No Claude-specific packaging or automatic catalogue upload was added. This task
performed no public registry writes and changed no live instance.

## Validation

Evidence is retained locally under `artifacts/versioned-client/`:

- Frozen dependency installation; initial and final static checks: 10/10 pass.
- Distribution tests: 108 pass, one opt-in Docker test skipped, 476 assertions.
  They cover SDK interruption/retry, missing SDK refusal, wrong package metadata,
  client archive tampering before writes, symlink refusal, version substitution,
  plugin changes during publication and real matching archive contents.
- General suite: 4,902 pass, 168 skip, zero failures, across 1,330 files.
- Actual 1.0.26 SDK installed from its tarball in Node: shared client/error
  identity, profile replacement and logout checks pass. The native
  Edge/Provider/Mongo test passes 43 assertions, including PAT calls, Page work,
  documentation and private upload/download verification.
- A real complete root build succeeds with the isolated version
  `1.0.26-client-validation-13989a1a-f5b3-4711-aed4-3547ef3f9809`. Its completed
  receipt verifies the catalogue, both images, CLI, SDK and plugin. No production
  tag or receipt was overwritten for that validation.
- Full `verify` was attempted. All diagnostic stages pass except historical
  binary upgrade and fresh CLI shared-stack browser setup. Both fail before
  business execution because Docker reports exhausted predefined address pools.
  These are the same environmental blockers observed during MCP retirement;
  unrelated networks were not pruned. Full verification is not claimed green.

See [phased publication](../development/publication.md) for the release commands
and recovery behavior.
