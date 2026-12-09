# CmsCore — Ulvia CMS platform

Bun and TypeScript workspace for Ulvia: contract-driven CMS features, a shared
HTTP Edge pool, a multi-instance Provider and the installation CLI. Reusable
packages follow one dependency direction:

```text
runtimes -> surfaces -> features -> platform -> foundation
```

## Start here

- [Install and operate Ulvia](docs/installation/README.md): local Control, public
  domains and HTTPS, upgrades and backups.
- [Connect an agent](docs/agents/README.md): the copy-and-paste SDK instructions,
  private browser sign-in, PATs and separate site profiles.
- [Create a first Page](docs/product/first-published-page.md): setup, collections,
  revision-checked editing, publication and browser verification.
- [Develop the workspace](docs/development/README.md): source startup, commands,
  tests, release preparation and operator diagnostics.
- [All documentation](docs/README.md): maintained guides, proposals and dated evidence.

## Install Ulvia

Install the released CLI with Bun, after completing the prerequisites in the
[installation guide](docs/installation/README.md):

```bash
bun add --global @cyaxis/ulvia@latest
ulvia configure --domain control.localhost --edges 1
ulvia apply
ulvia status
```

Startup prints the path to the protected initial administrator file. Open the
Control URL it reports, complete `/.cms/setup`, then create logical sites through
Control's admitted Hosting capabilities. Fresh instances contain system APIs and
an administrator, with zero Pages and collections. Collections are authored,
published and installed explicitly; no administration Page collection is bundled.

Agents use `@cyaxis/ulvia-sdk` with a site/account PAT. The SDK supplies a local
browser connection form; passwords and PATs stay outside the conversation. CMS
capabilities execute through admitted HTTP bindings. See the
[agent guide](docs/agents/README.md) for release prerequisites and the exact prompt.

## Workspace

| Path | Responsibility |
| --- | --- |
| `packages/foundation/` | Generic binary, storage, crypto, HTTP, logging, image and search utilities. |
| `packages/platform/` | Contracts, Provider models, Gateway, authoring SDK, HTTP client and Workflow language. |
| `packages/features/` | Content, authentication, files, repository, hosting, monitoring, events, workflows, forms, email and documentation. |
| `packages/surfaces/` | Injectable CMS Edge and official Ulvia Provider HTTP applications. |
| `packages/runtimes/` | CLI, HTTP client CLI/Node adapter and separate Edge/Provider composition roots. |
| `infra/` | Bootstrap, images, SDK/plugin archives, release qualification and distribution publication. |
| `tests/` | Cross-package integration, browser/TLS journeys and measured performance harnesses. |
| `quality/` | Static architecture, style, types, logging, dead-code and repository-shape checks. |
| `docs/` | Current guides, explicitly proposed work and dated validation evidence. |

The [package map](docs/architecture/packages.md) names every package. Import
workspace packages through declared exports. Features own business rules;
surfaces receive dependencies; runtimes read environment, choose adapters and
start listeners. Platform depends only on Platform and Foundation. Package-local
`AGENTS.md` files define implementation invariants.

The Provider owns persistent state and serves many logical instances. Shared
Edges resolve the hostname at every ingress and forward Content-owned resources.
Creating a site starts no process. Registry is an explicitly enabled capability
on an ordinary instance, using the same Provider, Edge pool and proxy.

## Work from source

Run commands from the workspace root with the Bun version pinned in `package.json`:

```bash
bun install --frozen-lockfile
bun run build
bun run check
bun run test
bun run verify
bun run perf --list
```

`build` prepares admitted bootstrap/runtime metadata, TypeScript outputs and
Content's browser runtimes. `verify` runs functional validation, including real
Mongo, browser and TLS journeys, plus static performance-plan guards. Docker
Compose, npm, Chromium and local listeners are required. Timed measurements run
separately with `bun run perf`, optionally selecting exact `--scenario` IDs.

The source CLI requires an explicit compatible image version on first apply:
`bun run ulvia -- apply --version <stack-version>`. Building TypeScript alone does
not update running containers. See [source startup](docs/development/README.md#local-cms).

## Releases

The distribution versions the installation CLI, SDK/plugin and Edge/Provider
images together. Contract, Provider manifest and collection versions are
independent. Verify and commit reviewed executable sources before a versioned
build, qualify that exact build with `bun run validate-upgrade --version <version>`,
then publish its sealed artifacts. Each new target requires a reviewed predecessor
and native upgrade journey; rebuilding invalidates the proof.

Build and publication do not deploy an installation. Follow the
[publication guide](docs/development/publication.md) and
[deployment lifecycle](docs/development/deployment-lifecycle.md) for upgrades,
maintenance, rollback and recovery.

## License

MIT — see [LICENSE](LICENSE).
