# Worker provisioning and operation

Candidate tooling, 2026-12-10. Run commands from the repository root with Bun
1.4.5. Operator configuration and keys must be regular, owned files inaccessible
to other users. Never put these files, raw disks or credentials in a release.

## Local installation

Prepare assets and the immutable tools image using the workstation recipe:

```bash
bun --no-macros run infra/agent-platform/workstation/prepare.ts
bun --no-macros run infra/agent-platform/workstation/bundle.ts
```

`prepare.ts` requires the existing host-proof assets and frozen dependencies.
It prints the exact image receipt path; retain that receipt and its hashed assets.
`bundle.ts` emits a standalone worker module and runtime receipt under artifacts.
They are local build artifacts, not published distribution admission.

Provision a private local worker with the exact absolute image receipt:

```bash
bun --no-macros run infra/agent-platform/workstation/provision.ts /absolute/image/receipt.json local-workspace
```

Provisioning validates existing material, creates keys only on explicit first
installation and starts one separately owned daemon. Repeating it refuses changed
configuration or missing existing keys. It emits the private node configuration
path. No workspace VM is created until an admitted client requests one.
The local prototype uses a private Unix socket; directory permissions are its
service boundary. Do not share that Unix account with untrusted Providers.

Set `execution-profile/v2.workspacesFile` to the node file. Explicitly allocate
workspace counts and the existing multidimensional resource ledger for the target
instance. `allocate-workspaces` creates/updates the encrypted instance pool using
an exact expected revision; `update-execution-allocation` updates existing limits
and instance policy with separate CAS revisions. Both are runtime package scripts.
They require private operator input; the workspace allocator also requires the
existing runtime KEK configuration. No instance administrator endpoint can raise
cluster ceilings. Reductions below retained resource use are refused.

## External workers

Copy the standalone bundle, matching Bun runtime, admitted kernel/VMM/jailer,
rootfs/template assets and private configuration to each server. Recompute the
CPU fingerprint there using `--describe-host`. Initialize its private key ring
explicitly with `--initialize-keys <absolute-key-file>` before normal
startup. The worker's configuration schema is in
`packages/runtimes/sandbox-worker/src/configuration.ts`.

Use a unique worker ID and local state directory. Start with the provided
`infra/agent-platform/workstation/sandbox-worker.service` template, adapted to
actual paths and resource capacity. It is an example, not an installed service.
Docker owns the VMM containers; its socket grants host-level operational power
only to the trusted worker service. The guest never receives that socket.

Configure TLS with a private CA, server certificate/key and an explicit list of
client certificate SHA-256 fingerprints mapped to service principals. The CMS
node file pins worker ID, host ID, image digest and resources, plus server name,
CA and its own client certificate/key. Runtime transport requires TLS 1.3, client
authentication and ALPN `ulvia-workspace/1`; plaintext TCP is unsupported.
Network/firewall rules and CA/private-key distribution remain operator duties.

A pool contains at most eight admitted nodes. Placement probes bounded worker
status and persists one assignment before creating compute. An unavailable worker
is not replaced for existing workspaces. Do not copy one worker state directory
onto two live servers; local `flock` cannot prevent distributed split brain.

## Shutdown, keys and recovery

SIGTERM drains requests, saves idle active workspaces and stops remaining VMMs.
A worker crash is handled by exact-label fencing on restart, then explicit
workspace recovery. CMS process restart does not delete worker state.
Keep the state directory and key ring on private durable storage; protect live
plaintext disks and decrypted restore files with host-volume encryption.

Key rings retain up to eight KEKs and wrapped data keys. Keep old unwrap keys
until their metadata/snapshots and backups are retired. Missing keys fail startup;
provisioning never silently generates replacement keys over existing state.
Backups must include matching state, keys and compatible admitted assets.

Read metadata without booting or reconciling machines:

```bash
bun --no-macros /absolute/worker.mjs --inspect /absolute/worker-configuration.json
```

Offline disk export takes `--export-disk /absolute/private-export-request.json`.
The request uses `workspace-disk-export-request/v1`, configurationFile,
workspaceKey from inspection, expectedRevision, a new outputDirectory and
acknowledgeCrashConsistent=true. It requires the worker to be stopped, takes its
host lock, fences only its owned orphan VMMs and exports the latest disk with a
hash receipt. It does not need a compatible live image and changes no original
record. Export may lose unflushed writes; it is not automatic migration/import.

## Capacity and rollout

Watch free disk, VMM count, retained records, reconciliation errors and unknown
quota holds. Metadata and protocol buffers, concurrency, executions, history and
snapshot bytes have explicit bounds. A full history requires a new worker;
deleted IDs remain tombstones to prevent replay. No unbounded background cleanup
or automatic deletion relieves operator capacity pressure.

Native scripts under `packages/runtimes/sandbox-worker/tests/native/` exercise the
real host and preserve private evidence under artifacts. The two-worker quota
journey is under the Provider runtime's composition/workspaces tests. Run normal
`bun run verify` before handoff. Distribution publication additionally requires a
reviewed executable commit, exact version build and sealed native upgrade proof.
