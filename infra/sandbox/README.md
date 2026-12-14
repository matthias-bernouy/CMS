# Sandbox infrastructure

Run from the repository root with frozen Bun dependencies installed.
This directory builds pinned assets and provisions independent sandbox workers.
CMS deployment belongs to the CLI and runtime composition.

| Directory | Responsibility |
| --- | --- |
| `firecracker/` | Bounded, digest-checked kernel/VMM downloads, sealed binary extraction, seccomp profile, filesystem ownership and vsock relay source |
| `compute/` | Read-only Bun guest with persistent workspace, guest execution protocol and reproducible minimal-image builder |
| `workstation/` | Fixed Linux image with Chromium, Node, Python, CLI tools and packages, guest init and proxy |
| `worker/` | Worker bundle, local node provisioning and systemd service template |

## Build pinned assets

Linux x86-64, Docker, Python, a C compiler, util-linux and e2fsprogs are required.
The builders download only their pinned upstream inputs. Run:

```sh
bun --no-macros run infra/sandbox/compute/prepare.ts
```

This prepares `artifacts/sandbox/firecracker/` and its minimal guest receipt.
Firecracker VMM and Jailer are pinned to 1.18.0, with the exact kernel and binary
checksums in `firecracker/assets.ts`.

## Build and provision a workstation

The workstation builder and local provisioner consume the operator-owned
`artifacts/agent-system/execution-profile.json`. Its JavaScript machine points
to the prepared Firecracker assets and an admitted compute image/template.
Mutable state and worker keys must remain private. Preparing the workstation
requires 20 GiB of build headroom and produces immutable image receipts.

```sh
bun --no-macros run infra/sandbox/workstation/prepare.ts
bun --no-macros run infra/sandbox/worker/bundle.ts
bun --no-macros run infra/sandbox/worker/provision.ts /absolute/image/receipt.json local-workspace
```

The provisioner writes a private worker configuration and exact pool-node receipt
under `artifacts/agent-system/ws/local-workspace/`. It refuses changed images,
missing keys, foreign process identities and unsafe socket directories on reopen.
The service template `worker/sandbox-worker.service` runs the bundled generic
worker on a separately configured host.

For acceptance commands see [Sandbox integration](../../tests/integration/sandbox/README.md).
The snapshots test uses only its disposable VM and in-memory test encryption key.
No old application instance, CMS login or model endpoint is required.
