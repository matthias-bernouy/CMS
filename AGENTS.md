# CmsCore Agent Instructions

These rules apply to the whole CmsCore workspace. When working inside a package,
also read that package's own `AGENTS.md`.
Package instructions override or specialize the rules below.

## Language

- Code, comments, identifiers, CSS classes, HTML attributes, page labels, and
  tests are written in English.
- Repository documentation is written in English by default.

## Workspace Shape

Reusable CMS packages live under five layers:

```text
runtimes -> surfaces -> features -> platform -> foundation
```

- `foundation/` contains generic utilities with no CMS-domain knowledge.
- `platform/` contains the Ulvia contract language, Provider models and generic
  capability execution. It depends only on Platform and Foundation packages.
- `features/` contains CMS domain modules, validation, default
  implementations, and optional HTTP handlers or registrars.
- `surfaces/` mounts features into HTTP applications. Surfaces receive
  dependencies through constructors or config; they do not pick production
  adapters.
- `runtimes/` are executable composition roots. They read environment,
  instantiate adapters, mount surfaces, and start listeners.

Direct product packages may live at `packages/<product>/` when they are not a
CMS layer. Official contracts and Provider manifests are generated from the SDK
feature inventory. The repository ships no prefabricated collections. Collection
authoring, admission, installation and publication remain generic domain APIs.

`@bernouy/ulvia-provider` is the provider-facing surface for the official
`ulvia/cms.*` contracts. It receives admitted releases and a capability
dispatcher from a runtime; it must not choose persistence or read environment
configuration. The local CLI launches `ulvia-provider-server` and
`cms-edge-server` as independent processes. Each server owns its concrete
adapter wiring; do not hide process ownership in a shared aggregate runtime.

Never introduce dependencies against the direction above. Same-layer dependencies use published package exports. Platform must never
import features, surfaces or runtimes.
New environment reads belong in runtimes. Existing `process.env.MODE` exceptions
are recorded in `quality/architecture/repository/repositoryPolicy.ts`; do not
expand that baseline to bypass dependency injection.

`content` owns the content persistence facade named `ContentRepository`,
metadata, structured data, dynamic indexing and sitemap snapshots.
`ulvia-contracts` owns contract definitions, validation, bindings, admission and
compatibility. `ulvia-providers` owns immutable Provider models, common selection
rules and read ports. `repository` owns persistent contract/provider catalogues,
installation/selection mutation workflows, collection admission and build tooling.
`cms-gateway` owns provider-neutral live invocation and provider-wide identities.
`files` owns namespaces, file credentials, uploads, immutable generations,
access signatures, storage metadata and image representations. Generic secret
storage and image transforms belong to Foundation. See the
[package map](docs/architecture/packages.md).

## Fresh Baseline

The current official baseline is `1.0.0`, with Ulvia-owned protocols and local
state formats starting at `v1`. It requires fresh catalogue and instance state.
Do not add readers, aliases, implicit defaults or backfills for the previous
platform. Missing mandatory persisted fields must fail without repairing data.
Keep future release evolution checks, explicit upgrades, key rotation and crash
recovery; those are current domain operations, not historical import paths.

## Imports

- Import workspace packages through their package name or declared subpath:
  `@bernouy/content`, `@bernouy/content/mongo`, etc.
- Inside a package, prefer the local path aliases already configured for that
  package (`cms-edge/...`, `content/...`, `http-runner/...`, and so on)
  over deep relative paths.
- Do not import another package through `packages/.../src/...`.
- Declare type dependencies with top-level `import type` statements. Inline
  import types (`import("module").Type` and `typeof import("module")`) are
  rejected by the architecture check, including tests and handwritten declarations.
  Runtime dynamic imports remain allowed.
- Network and persistence adapters are composition-root imports. Keep them out
  of production surface code and browser bundles. Tests may compose adapters;
  follow any stricter package-local instructions.

## Public Boundaries

- Every exported subpath must be declared in the package's `package.json`.
- Root exports should stay adapter-light. Put optional adapters and browser-only
  surfaces in explicit subpaths.
- `interfaces/` files define contracts and types. Keep executable logic in
  `core/`, `default-implementation/`, `http/`, or surface code.

## File Size

- Aim to keep handwritten source, test, style, template, workflow, and
  configuration files near 150 physical lines. Files above 180 lines deserve
  extra review, but size alone is not a reason to split a cohesive file.
- Use the repository-shape diagnostics as guidance. Decide whether a split
  improves responsibilities and readability; do not split mechanically or
  compress formatting merely to satisfy a number.
- Generated artifacts, lockfiles, and genuinely atomic declarative contracts
  such as schemas may naturally exceed these guidelines.

## Directory Shape

- Aim to keep each directory near seven immediate files and subdirectories.
  Eight entries produce an informational finding; more than eight produce a
  blocking error.
- Directory fanout checks cover each real package root
  (identified by its `package.json`), all descendants, and `quality/`. Repository,
  layer-grouping, documentation, and infrastructure directories outside those
  roots are not subject to this structural limit.
- Group entries by a clear responsibility. Do not create vague catch-all
  folders merely to move entries below the limit.

## Code Style

- Run `bun run format` after editing JavaScript or TypeScript. It applies the
  workspace formatter and the configured safe and unsafe style fixes; inspect
  the resulting diff before handoff.
- Use braces for control-flow bodies and keep executable block contents on
  separate lines. Keep one executable statement per physical line and do not
  add empty statements or duplicate semicolons.
- Inline braces remain valid for object literals, destructuring, imports,
  exports, and types. The two semicolons in a `for (;;)` header are syntax, not
  empty statements.
- Generated bundles and files governed by an external format may be excluded
  narrowly in `biome.json`. A handwritten exception requires a local Biome
  suppression with a concrete reason; do not disable a rule for an entire
  package to avoid formatting code.

## Commands

Use Bun commands from the workspace root unless a package says otherwise:

```bash
bun install
bun run check
bun run verify
bun run perf
bun run format
bun run build
bun run test
bun run validate-upgrade --version <version>
bun run publish --version <version>
bun run clean
```

`bun run build` first generates the admitted official bootstrap and runtime
metadata under package `dist/` directories, then emits TypeScript project
references and builds the Bloc behavior and binding-core runtimes owned by
`@bernouy/content`. Generated runtime metadata is not tracked by Git; historical
admitted compatibility snapshots remain versioned source data. A versioned build also
records the CLI, SDK and plugin archive hashes, image identities and a catalogue fingerprint in
one CLI receipt under `artifacts/distributions/<version>/cli/`. `publish` consumes only that build, without
regeneration or personal release-cache discovery. Contract versions remain independent.

## Agent Validation Loop

- In a new worktree, make frozen dependencies available with
  `bun install --frozen-lockfile` before running the initial check.
- For code changes, run `bun run check` before making changes and `bun run
  verify` before handoff. Run them in the same task workspace so the final report
  can be compared with that task's starting state. `verify` includes the functional browser and TLS journeys plus static
  performance-plan/harness checks; Docker Compose, Chromium and local listeners
  are required. Real performance measurements and budgets belong to `bun run perf`,
  which is separate and supports `--list` and repeated exact `--scenario` IDs.
  Do not start a long measurement campaign merely to validate unrelated changes. Missing prerequisites fail verification.
- When concurrent work may modify the same checkout, create or use an isolated
  Git worktree before the initial check. Read-only reviews can share a checkout.
  Do not fix findings from another worktree or unrelated pre-existing findings
  merely to make the global report cleaner.
- Before publishing any distribution phase, run `verify`, commit the reviewed executable sources, build the exact version, and run `bun run validate-upgrade --version <version>`. Publication requires the sealed native upgrade proof for that exact receipt and image identities. Review the predecessor and the real native journey in `infra/releases/validation/policy.ts` for every new target version; a previous release's proof or a unit-only migration result is insufficient. Rebuilding invalidates the proof. Do not deploy to production before the reviewed local upgrade and rollback/restart/recovery journeys pass.
- Address errors introduced by the task. Review new `INFO` and `WARNING`
  findings in the task's scope as guidance. A directory-fanout `ERROR` is
  blocking and must be resolved.
- A file-size finding may remain when the file is clearer without an artificial
  split; mention that decision in the handoff when the task introduced it.

## Documentation

- Feature-package `docs/` directories are compiled into published contract
  documentation, including Markdown files without capability links. Write them
  for agents using the capabilities: task workflows, semantic constraints,
  refusals and result verification. Put implementation details, adapter/storage
  protocols and operator commands in repository-root `docs/development/` or
  `docs/architecture/`; put dated implementation reviews in `docs/quality/`.

- [docs/README.md](docs/README.md) is the documentation index.
- [Workspace architecture](docs/architecture/README.md) explains package boundaries.
- [Development](docs/development/README.md) documents current commands and validation.
- Package `AGENTS.md` files are the source of truth for package-local contracts
  and gotchas.
- Keep docs factual and source-backed. If code and docs disagree, inspect the
  code before editing the doc.
- Date historical audits and measurement reports explicitly. Preserve their
  evidence as historical; do not present old counts or command results as
  validation of the current checkout.
- Distinguish implemented domain APIs, mounted runtime flows and planned work.
  An admitted artifact is not necessarily executable, installed or published.
- Use exact package names, export subpaths, route paths, and command names.
- Do not preserve stale names such as removed packages or old directory layouts
  when a source file shows a newer contract.

## Tests And Safety

- Match the existing test style. Add focused tests when behavior changes.
- For documentation-only changes, the before/after `check` loop is optional:
  run `git diff --check` and verify local links after moves. Check generated docs
  or executable examples when the change requires it.
- Do not overwrite unrelated dirty work. Read existing changes before touching a
  modified file.

## Security And Performance Evidence

- Assess affected callers of shared code, including unchanged files. Passing
  automated checks is not evidence of a complete security or performance review.
- For data mutations, test authorization and invalid input; refusals must leave
  business state unchanged. Security journal entries and refusal counters may
  still be emitted. For instance-scoped changes, attempt cross-instance access.
- For persistence lists, verify pagination, operation count and loaded volume.
  For uploads/downloads, check size/concurrency bounds and resource release.
- For caches, verify key completeness, entry/byte/pending-load bounds,
  invalidation and failed loads. For per-request code, provide before/after
  operation/internal-call counts; include latency or CPU measurements when
  relevant to the change.
- Cite relevant test paths/names or measurements and remaining limits in the
  handoff. Keep evidence proportionate: labels and documentation ordinarily need
  no new security/performance tests. Explain any relevant omitted verification.
