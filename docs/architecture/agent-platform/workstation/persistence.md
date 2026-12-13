# Persistence, hibernation and recovery

Implemented candidate, 2026-12-10. Records are strict `workspace/v1` documents
bound to owner, ID, exact image, revision, incarnation, lifecycle, timestamps,
committed snapshot and execution receipts. Missing required fields fail;
there is no historical repair or implicit default workspace.

## Durable transitions

The single worker controller serializes each workspace. A local OS lock fences
only VMMs carrying that worker state's exact host label at restart. This is not
a distributed lease or a cross-server failover service.

```mermaid
stateDiagram-v2
  [*] --> Creating
  Creating --> Active: boot confirmed
  Active --> Suspending: explicit or idle
  Suspending --> Suspended: generation committed and VMM stopped
  Suspended --> Resuming: admitted new incarnation
  Resuming --> Active: exact restore confirmed
  Active --> Failed: interruption or unknown outcome
  Suspending --> Failed: save or stop failure
  Resuming --> Failed: restore failure
  Failed --> Resuming: explicit memory-loss acknowledgement
  Active --> Deleting
  Suspended --> Deleting: deletion or expiry
  Failed --> Deleting
  Deleting --> Deleted: physical removal confirmed
```

Metadata uses private encrypted files, bounded records, atomic rename and fsync.
Reads expose committed revisions only. An ambiguous metadata persistence failure
marks the worker unavailable and stops live machines while preserving their
latest disks. Restart inspects actual durable state and requires explicit
recovery for interrupted transitions; the process never claims an uncommitted
state or tries to repair it with defaults.

A receipt binds execution ID to the code digest before guest dispatch. Reusing an
ID cannot execute code twice; changed input, expired results, refused dispatch and
uncertain outcomes are distinguished. Only the latest bounded output/error is
retained. A dispatch handshake rechecks authority after durable admission and
before the guest begins. Losing its acknowledgement remains conservatively
uncertain. Cancellation does not roll back external CMS actions.

## Save and resume

Metadata reads do not renew idle time. A one-second bounded worker scan selects
at most two idle/expired records and skips busy workspaces. Running code has a
separate deadline. After 900 seconds without admitted work, the supervisor
quiesces the guest, flushes disk IO, pauses Firecracker and captures memory/state.
Memory, state and disk are streamed into authenticated owner/image/generation-
bound files. The complete reference is committed before compute terminates.
Only confirmed termination permits `suspended` and compute quota settlement.

The previous sealed generation remains until its replacement is committed.
Restore uses exactly the committed generation, verifies authentication and creates
one new incarnation. Its decrypted memory backing file remains pinned for the
VMM's lifetime. Old execution channels are invalid even when JS globals survive.
External Browser sessions, model jobs and CMS transactions need fresh observation.

The initial retention is explicitly 30 days. Suspended expiry enters ordinary
fenced deletion; failed cleanup remains visible and charged. Current UI exposes
expiry, saved generation and snapshot bytes. Advance notification is not
implemented. Metadata history has a hard 4096-record limit per worker, including
tombstones; operators must roll new workers before that capacity is exhausted.

## Crash recovery and uncertain actions

A healthy hibernation restores JS globals and files. A host/process crash may lose
unsaved memory and unflushed disk writes. Startup physically fences old VMMs and
marks interrupted active work failed. Explicit cold recovery requires current
revision, incarnation and memory-loss acknowledgement. It prefers the latest live
disk, otherwise the latest authenticated sealed disk. An invalid latest disk is
an error, never permission to fall back to an older generation or empty disk.

Run completion/cancellation retires its task bridge. Agent conversation lifecycle
mutations and runs share a persisted lease, so another coordinator cannot start
work during unresolved workspace maintenance. Unknown business effects retain
run history. The owner may acknowledge independently inspected effects before a
new task; this does not replay work, certify success or clear unknown model usage.

Lost keys, image mismatch, corruption and uncertain physical stop require operator
attention. Read-only inspection and offline crash-consistent disk export are
available without booting a guest. Export refuses a running worker, requires exact
record revision and writes a new private destination with a digest receipt.

## Resource accounting

The pool reserves instance slots before host effects. For disk size `d` and guest
memory `m`, retained reservation includes `d` disk bytes and `d + m + 64 MiB`
snapshot bytes. Active scratch adds `max(d + m, 2m) + m + 64 MiB`, separately from
vCPU and host-memory reservations. This covers two generations and pinned restore
memory under the serialized streaming implementation; no compression saving is
assumed. Immutable shared image storage is operator-managed host capacity.

With two 2 GiB disks and one active 2 GiB guest, snapshot reservation is about
14.2 GiB, plus 4 GiB disk capacity. Existing Browser/ephemeral use needs additional
allocation. Sleeping releases CPU/RAM only after confirmed stop. An unreachable
assigned worker retains affinity and reservations; no replacement is started
elsewhere. Persistent Mongo accounting and an encrypted bounded pool document
preserve those decisions across Provider restarts.

[Firecracker snapshot support](https://github.com/firecracker-microvm/firecracker/blob/main/docs/snapshotting/snapshot-support.md)
explains the separately managed disks, protected snapshots and backing-file lifetime.
