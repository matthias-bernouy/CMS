# Sandbox integration

The ordinary test command runs the binary extraction and filesystem ownership
checks under `images/`. They need Python and e2fsprogs.

## Concurrent quotas

```sh
ULVIA_RUN_SANDBOX_MONGO=1 bun test tests/integration/sandbox/quotas.mongo.test.ts
```

Requires Docker. The test owns a temporary standalone Mongo container and database.
Twelve concurrent clients contend for two reservations. It checks restart retention,
cross-provider settlement refusal and idempotent slot release. Cleanup removes only
its owned fixture. `bun run verify` enables this test.

## Jailed Firecracker snapshot

Prepare assets using [sandbox infrastructure](../../../infra/sandbox/README.md).
Linux KVM, Docker, the pinned kernel/VMM, a prepared compute receipt and 1.5 GiB
of snapshot headroom are required. No model or CMS instance is used.

```sh
ULVIA_RUN_FIRECRACKER=1 bun test tests/integration/sandbox/firecracker/snapshot.native.test.ts
```

This test starts a disposable VM with the Jailer and no network device.
It checks denied host secrets, repository and Docker-socket access, blocked direct
network access, retained JS memory and files after stop/restore, encrypted snapshot
owner binding and refusal of the retired channel. Its 120-second deadline is
specific to this acceptance journey. Without the explicit opt-in, it is skipped.
Results stay under `artifacts/sandbox/firecracker/` for inspection.

The helpers under `firecracker/` are test-only VMM, channel and encryption adapters.
Production snapshot keys and authorization remain in the generic Sandbox runtime.
Worker native lifecycle, recovery, egress and pool isolation checks remain in
their owning package tests.
