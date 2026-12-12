# Source epoch migration

This change introduces `ulvia-source/v1` catalogue artifacts and an explicit
`ulvia-source/v1` system-plan marker with exact Source pins. Missing persisted
fields refuse ordinary startup. Existing Mongo business data is retained; this
is not a PostgreSQL conversion.

## Review before maintenance

The reviewed native predecessor for the first Source release is software 1.0.28,
commit `44a020a7eb79d94602c5449d4d60d7c5e15e53ed`. The release validation policy
currently targets 1.0.29. This policy does not itself publish a distribution.
Build, verify and seal the exact target receipt using the normal release workflow
before deployment. Never substitute a proof for different image identities.

Keep the previous binary/images and sufficient space for a complete cold checkpoint
of the instance registry, Mongo databases, files and runtime state. Download/build
images before the maintenance window. Resolve unfinished instance/site transitions
using the previous version first. The migration preflight refuses unknown host
pins, changed semantics and selected external legacy Provider installations. An
external implementation needs a reviewed Source conversion; the recipe does not
guess ownership or connection policy.

Installed collections and page requirements must also accept the target contract
versions. This epoch uses `ulvia/cms.installations@3.0.0`; a requirement limited to
`^1.0.0 || ^2.0.0` correctly blocks maintenance even when the retained HTTP
capability identifier is unchanged. Prepare a new compatible collection release,
review it with the collection upgrade workflow against both installed and target
execution, and apply it before the Core migration. Keep the original immutable
releases, grants and editorial content. Widening a collection interface requires
a minor release; a prerelease does not satisfy ordinary stable dependency ranges.
Do not bypass the usage inventory or rewrite old release digests to pass preflight.

## Execute and recover

Use the reviewed CLI release and its ordinary coordinated upgrade:

```bash
ulvia upgrade --version <reviewed-version> --backup-directory <checkpoint-directory>
```

The CLI coordinates maintenance, drains writers, checkpoints the stopped stack,
reviews the pinned offline migration and activates the new images. The recipe
admits canonical Sources and assets before switching private execution approvals,
selections and the instance plan. Account/instance/installation identities, token
references, grants, operation receipts and business payloads retain their authority.
The previous immutable contract catalogue remains historical evidence; it does not
become a normal runtime fallback.

Before activation, a failed candidate restores the complete checkpoint and old
binary/data. After activation, new committed writes must be kept: resume the same
upgrade journal with `ulvia upgrade`, rather than copying the old checkpoint over
live state. An ordinary stop/start must retain the activated pins and credentials.
Do not delete the checkpoint until post-upgrade checks have passed.

## Acceptance evidence

The native journey uses the actual 1.0.28 CLI and images, creates a Control and four
hosted demo sites through the old HTTP/browser flows, then upgrades to locally built
candidate images. It verifies pages, accounts/PATs, namespace authority, exact public
Registry bytes, Forms receipts, retained files and cross-site credential refusal.
It kills the paused candidate to verify cold rollback, kills the CLI after activation
with new committed data, resumes, then stops/starts and verifies all five sites again.

Run the complete acceptance suite in the task worktree:

```bash
bun run verify
```

The dedicated Source journey is
`packages/runtimes/ulvia-cli/tests/stack/maintenance/upgrade/system.journey.test.ts`.
The Mongo migration fixture also covers disabled instances, repeated reopenings,
wrong plans and preservation of business bytes. Native fixtures are isolated;
passing them does not authorize or perform production deployment. Journey duration
includes fixture provisioning and injected failures and must not be presented as a
measurement of production downtime.
