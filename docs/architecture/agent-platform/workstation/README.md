# Persistent agent workstation

Implementation candidate in the persistent agent worktree, 2026-12-10. This is
not a published distribution or a production deployment. See the
[mounted application](../../../development/agent-platform-application.md) for
instance-specific evidence; older contract selections retain ephemeral execution.

## Service boundaries

`ulvia/sandbox@1.1.0` adds persistent workspaces to the existing five ephemeral
operations. `ulvia/agents@1.2.0` associates a private conversation with one lazy
workspace and uses current user rights by default; exact 1.1 installations retain
their grant restrictions. Browser remains the independent `ulvia/browser` service. Generic
Providers can use Sandbox without creating an Agent conversation.

```mermaid
flowchart LR
  Agent[Agents or another Provider] --> Gateway[Gateway]
  Gateway --> Sandbox[Sandbox lifecycle and instance allocation]
  Sandbox --> Pool[Pinned worker pool]
  Pool --> Local[Local Unix worker]
  Pool --> Remote[External worker over mutual TLS]
  Local --> VM[Private microVM]
  Remote --> OtherVM[Private microVM]
  VM --> Bridge[Current execution SDK and CLI bridge]
  Bridge --> Gateway
```

The local and external modes use the same controller, metadata, image admission,
owner rules and RPC protocol. Local provisioning starts a separate worker process;
it does not put untrusted code in the CMS process. External workers need the
standalone Bun bundle, Docker/KVM, admitted assets, private storage and keys.
There is no automatic migration or cross-host failover.

Foundation owns VMM, snapshots, worker transport and generic workspace records.
Sandbox owns capability authorization, jobs and pooled allocation. Agents owns
conversation association, user/task authority and private execution bridges. Runtimes
compose persistence, credentials, worker endpoints and concrete adapters.

## Current profile

| Dimension | Implemented initial value |
| --- | --- |
| Guest | 2 vCPU, 2 GiB RAM, 128 guest tasks, 256 descriptors per process |
| Host VMM reservation | 3 GiB; snapshot scratch is accounted separately |
| Root | Immutable 2 GiB Linux image, no writable host mount |
| Workspace | Private 2 GiB ext4 disk at `/workspace` |
| Temporary filesystem | 256 MiB; not a durable artifact store |
| Guest authority | UID 1000, no capabilities, NIC, Docker socket or KVM device |
| Execution | One operation per workspace, bounded by the 300-second job deadline |
| Captured output | At most 64 KiB, explicit truncation |
| Idle | Save and stop after 900 seconds without admitted work |
| Retention | Explicitly configured 30 days, visible expiry |
| Initial instance policy | Two retained workspaces, one active; operator allocated |

Limits can narrow resource use; stored workspaces do not guarantee immediate
compute availability. The pool supports at most 16 retained and four active per
instance, bounded further by worker capacity and the cluster's resource ledger.
These are implementation ceilings, not measured production host capacities.

## Ownership and authorization

The Gateway supplies the verified instance, site and source installation.
Sandbox derives ownership from this tuple; contracts in one installation share
that owner. A second installation cannot access the first one's workspaces.
Worker transport additionally namespaces ownership by the authenticated service.

Agents persists an encrypted, immutable association between conversation,
administrator and workspace. Its workspaces require an exact current Agent
execution bridge: they cannot fall back to another run's rights or the generic
Provider bridge. Run and workspace lifecycle admissions serialize through the
same persisted conversation lease, including across coordinators.

No bearer credential enters the VM. JavaScript and the local `ulvia` CLI call
through an execution-bound bridge. Authorization is checked just before code
starts and again for SDK calls; long jobs are also checked once per second.
Run completion or cancellation retires its bridge. Saved closures, child processes
and restored memory cannot reuse an old execution channel.

Generic Providers use their own current machine authority and approved manifest
requirements. They gain no implicit administrator or Agent task delegation.

## Delivered and deferred

Implemented native journeys cover actual tools, CLI, owner separation, durable
receipts, save/restore of a JS variable and file, worker restart, a real 15-minute
idle interval, stale CLI rejection, crash recovery, disk export and a two-worker
pool with persistent Mongo quota accounting. The TLS transport is tested with
separate local processes and enrolled certificates; external hardware deployment
has not been validated by those local tests.

The fixed offline dependency catalogue is available now. Arbitrary package
installation, registry brokering, automatic image migration, user-facing artifact
transfer/export and cluster allocation UI are separate work. Allocation currently
uses explicit operator commands; the proposed Hosting capability inventory is
not mounted by this implementation. Production publication still requires the
repository's reviewed commit, verification, exact build and native upgrade proof.

See [image and tools](image.md), [persistence and recovery](persistence.md) and
[worker operations](operations.md).
