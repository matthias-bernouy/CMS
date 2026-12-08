# Publishing a distribution in phases

Build one exact distribution, then publish its runtime and catalogue independently.
`publish` consumes the existing receipt in `artifacts/distributions/<version>/cli/`:
CLI, SDK and plugin archive hashes, Git revision, inspected image config identities
and catalogue hash.
It never rebuilds artifacts or reads the personal release cache. Contract release
versions remain independent of the shared CLI/SDK/plugin/Provider/Edge distribution version.

## Normal release

```bash
bun run verify
# Commit the reviewed executable sources before the versioned build.
bun run build --version 1.0.27
bun run validate-upgrade --version 1.0.27
bun run publish --version 1.0.27
```

The default phase is `all`: publish and verify both official Docker images, publish
and verify the exact CLI and SDK archives under `runtime-1.0.27`, publish the catalogue, then
promote both packages’ npm `latest` for stable releases or `next` for prereleases. Publication of the
runtime does not activate it on a server. Existing exact published bytes are reused.

## Required upgrade evidence

All publication phases refuse before remote calls without a successful native
upgrade proof for that exact receipt, Git revision, CLI/SDK/plugin archives,
catalogue and image identities. `validate-upgrade` requires clean committed
executable sources, checks them again after the journey, and seals the test log's
SHA-256 with the build fingerprint. A rebuilt or modified artifact invalidates
the proof. A failed test or a missing completion marker cannot authorize publication.

The release policy in `infra/releases/validation/policy.ts` deliberately names
one target and one reviewed predecessor. For `1.0.27` the predecessor is the
released `1.0.25` source revision. A different target is refused until its
predecessor and native journey are explicitly reviewed. Do not copy a proof or
only change its version. The journey must verify baseline upgrade, rollback
before opening, restart and activation recovery against the exact candidate.

The [native system journey](../../packages/runtimes/ulvia-cli/tests/stack/maintenance/upgrade/system.journey.test.ts)
uses the real baseline CLI/API, publishes immutable Registry bytes, retains
accounts/PATs, Pages, files and Forms receipts, kills the paused candidate to
prove cold rollback, then kills the CLI after activation and verifies that newly
committed writes survive resume and restart. Version aliases used for isolated
test images retain verified source revision labels; they do not substitute a
mock Provider or a manufactured database state.

## Upgrade the receiving Repository before admitting a new format

A Repository using an older parser can refuse new contract events or Workflow
manifests. Publishing declarations cannot update that parser. Use the same build
across these steps:

```bash
# On the publisher, with the build already prepared:
bun run publish --version 1.0.27 --phase runtime

# On the server hosting the receiving Repository:
bun add --global @cyaxis/ulvia@1.0.27
ulvia upgrade --version 1.0.27 --plan
ulvia upgrade --version 1.0.27

# Check the receiver's selected Registry version as described below.
# Back on the publisher, after that check or explicit instance upgrade:
bun run publish --version 1.0.27 --phase catalogue
```

Use the installation's existing data/config environment for the server commands.
The protected [upgrade workflow](deployment-lifecycle.md) retains its backup,
maintenance frontend, migration planning and recovery semantics. Publishing does
not perform that deployment. Initial system declarations are bundled with the
runtime and do not require first publishing them to the receiving catalogue.

Check the receiving instance's selected Registry contract as well. Updating an image
preserves existing contract pins except for transitions explicitly included in the
reviewed migration plan. For this build, `ulvia/repository@1.6.0` supplies Workflow
manifest publication. If the receiving instance still selects an older Registry,
use the existing reviewed instance system-upgrade API before the final catalogue
retry. The loopback operator routes are `POST /ulvia/operator/instances/:instanceId/system/plan`,
then `/system` with the returned plan digest; `/system/resume` resumes an interrupted
transition. Review and apply require operator authentication, a current local administrator,
the current instance revision and the exact shipped target manifest digest. Apply
also requires the review's plan digest. Resume takes the administrator subject and
uses the already recorded transition.
See the [route implementation](../../packages/surfaces/ulvia-provider/src/transport/systemUpgradeRoutes.ts)
and [review rules](../../packages/runtimes/ulvia-provider-server/src/runtime/instances/system/execution/upgrades.ts).
This publication change adds no instance-upgrade command or automatic selection switch.

Do not rebuild or replace artifacts between phases. If release bytes need to
change after publication, build a new distribution version. An already published
npm version cannot be replaced.

## Phase guarantees

- `runtime` needs the saved build, local Docker images, Docker publishing credentials
  and Bun's npm publishing credentials. It never contacts the Ulvia Repository or
  reads its saved PAT connection. It does not require npm CLI and never promotes
  `latest` or `next`. The exact version is publicly installable once published;
  its preparation tag is not an access restriction.
- `catalogue` requires the saved build, matching public images and matching npm
  archive metadata. It does not require the local Docker images or daemon. It
  needs the saved Repository publisher connection and the npm CLI with credentials
  for promotion. Missing/conflicting runtime artifacts refuse before catalogue
  writes. The catalogue uses its existing ownership and immutable admission gates.
- `all` performs both phases. A Repository refusal leaves the runtime available
  with catalogue publication incomplete. Promotion happens only after catalogue
  success and fresh runtime verification.

The catalogue phase checks the current channel before promotion and refuses a
version lower than its current target. Exact retries are idempotent, including
lost acknowledgements reconciled by reading remote state. Failures report the
phase and an explicit resume command; no cross-registry rollback is attempted.
No local completion journal is trusted as evidence of a remote publication.

After a CLI/SDK upload or npm channel write, confirmation polls public registry
metadata with exponential delays from one second up to 30 seconds, for at most
20 minutes per confirmation. Progress output distinguishes waiting from success.
Missing metadata, transient connection failures and HTTP 429/500/502/503/504 can
be retried during confirmation. HTTP authorization refusals, malformed metadata
and mismatched archive integrity still fail immediately. Preflight read failures
remain refusals before a write. Existing `no-cache` requests do not guarantee
immediate availability: npm can process a newly uploaded package before exposing
it. See [npm publish-time scanning](https://github.blog/changelog/2026-07-28-npm-publish-time-malware-scanning-and-dual-use-metadata/).

Confirmation repeats reads, never the upload or channel write. An exhausted
window leaves publication unconfirmed and reports the same-build resume command;
it does not treat absence as permission to replace release bytes. A fresh process
has no durable pending-upload journal: if a previous accepted version is still
hidden, another invocation can attempt an upload, which npm's immutable-version
rule must reject; it then reconciles through the same bounded reads. Once the
matching version is visible, retries skip its upload.

## Registry checks and operating limits

Docker publication checks the official public Docker Hub manifests against the
image ID recorded by local image inspection. Depending on Docker’s image store,
that ID can address the OCI index, the runtime manifest, or its configuration.
Manifest bytes, their reported digests and referenced runtime manifests are checked
before matching the recorded ID against those verified addresses. A different
index cannot satisfy an index-pinned receipt even when its runtime config is
unchanged. Exactly one runtime platform per component is supported, with optional
matching BuildKit attestation descriptors.
Builds predating the SDK/plugin receipt fields must be rebuilt before publication. Layer transfer and
validation remain Docker's responsibility. Publication uses
ordinary Docker credentials; public metadata reads use ephemeral pull grants
restricted to the official repositories and fixed registry/auth origins, following the [Registry V2 API](https://distribution.github.io/distribution/spec/api/) and [token protocol](https://distribution.github.io/distribution/spec/auth/token/).

npm version metadata must match package name, version and the exact archive's
SHA-512. Publishing uses Bun; channel promotion uses `npm dist-tag add` against the
fixed official npm registry, explicitly overriding a configured `@cyaxis` scope registry. See [npm dist-tag semantics](https://docs.npmjs.com/adding-dist-tags-to-packages/). Configure credentials for both tools. npm CLI presence
is checked before writes in `all` and `catalogue`.

Public registry reads can fail on rate limits or outages; they refuse rather than
assume an artifact is missing. Metadata reads have 15-second header/body deadlines
and byte bounds: 64 KiB Docker grants, 4 KiB missing-manifest errors, 1 MiB manifests
and npm metadata. Indexes are limited to 16 descriptors and two manifest reads per
image verification. Redirects are refused and descriptor URLs are never followed.

Run only one publisher for the release channels at a time across machines. The
native filesystem lock serializes this checkout's build/publication, and the
remote pre/post checks detect observed conflicts; Docker tag writes and npm
channel updates do not provide a distributed compare-and-swap. Enable registry
immutable-tag policy where applicable. These commands do not configure it.

## Agent distributions

The release argument is the only version input. Build produces
`artifacts/distributions/<version>/sdk/cyaxis-ulvia-sdk-<version>.tgz` and
`plugins/ulvia-sdk-<version>.tar.gz`. Both plugin manifests and its embedded SDK
receive that same version; source plugin metadata is a versionless template.
The SDK tarball contains the exact plugin archive under `plugins/` and is
published as `@cyaxis/ulvia-sdk`. The plugin itself includes only SDK runtime
files, not the surrounding npm archive, so this packaging cannot recurse.

Both packages are preflighted before remote writes. A missing/conflicting SDK
blocks catalogue publication and channel promotion just like a missing CLI.
A partial two-package promotion can be resumed with the same build; it is not
atomic. The process does not submit plugins to OpenAI or Claude catalogues.
Only the existing Ulvia OpenAI/Codex package is generated today; no dedicated
Claude packaging is claimed. Publishing does not update installed plugins.

## HTTP system migration in 1.0.27

The image-owned offline recipe explicitly recognizes the exact shipped Provider
manifests from `1.0.25` and `1.0.26`. It preserves surviving HTTP/domain semantics,
installation identities, endpoints, configuration and secret references, validates
consumer ranges/grants and replaces system selections under revision checks.
Historical retirement declarations are admitted metadata, never executable claims.

Unknown manifests, active transitions, incomplete usage inventories, incompatible
consumers and published workflows pinned to withdrawn native releases refuse.
No flag bypasses these checks. Planning is read-only and application rechecks its
digest. A partial application requires the protected cold-checkpoint recovery;
never repair selected releases by hand or fabricate local services metadata.

The native CLI workflow owns its complete stack. An installation created by manual
Compose or using a shared external Nginx/ACME proxy must retain that topology and
follow an explicitly rehearsed operator procedure. Rehearse on an isolated,
consistent copy of its database/files first, stop only its own application writers
for the checkpoint, preserve other projects and the shared proxy, and validate
the paused target before reopening traffic. Do not run `ulvia apply` to adopt a
manual deployment or delete its services state to make `upgrade` accept it.
