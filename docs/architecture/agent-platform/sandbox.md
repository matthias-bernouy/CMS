# `ulvia/sandbox` — 20 proposed capabilities

Status: full target proposal. The mounted `1.0.0` has five capabilities; see
[application integration](../../development/agent-platform-application.md).
The complete target below requires new SDK admission and reviewed version
evolution, without changing admitted release bytes. The
[persistent workstation design](workstation/README.md) specifies the proposed
image, CLI, dependency installation and durable workspace lifecycle. All target capabilities
use the [shared protocol](policy.md), `access: admin` and guard P. Ownership is
the site and source installation; there is no caller-supplied owner or contract
scope. All referenced environments, executions and paths must belong to it.

## Data types and lifecycle

`Environment` = `{id, revision, state, createdAt, updatedAt, lastActivityAt,
idleTimeoutSeconds, suspendedAt:Date|null, expiresAt:Date|null, profileRef,
incarnation:int>=0, resources:{vcpu,memoryMiB,diskLimitBytes}, usage:{diskBytes,
snapshotBytes}, snapshot:{generation,digest,createdAt,compatibilityRef}|null,
pendingJobId:Id|null, failure:{code,message}|null}`. States: creating/active/
suspending/suspended/resuming/deleting/deleted/failed. Snapshot paths and raw
snapshot bytes are never consumer-visible.

`Execution` = `{id,environmentId,incarnation,revision,state,createdAt,startedAt:
Date|null,finishedAt:Date|null,deadlineAt,exitCode:int|null,signal:string|null,
outputBytes,outputTruncated:boolean,error:{code,message}|null}`. States follow
Job; `uncertain` means external effects need inspection, not automatic retry.
`File` = `{path,type:"file"|"directory",revision,digest:Digest|null,sizeBytes,
modifiedAt}`; a directory has no content digest. `Path` is a relative UTF-8 POSIX
path <=1024 characters, depth <=16, component <=255 bytes; reject absolute paths,
NUL, dot/dot-dot segments and reserved runtime paths. Root is `.` only for lists.
Use descriptor-relative beneath-root filesystem access: validation alone cannot
prevent symlink races. V1 refuses consumer-created symlinks, devices and sockets
through file APIs; executable code cannot use links to reach outside its VM.

`Job` uses policy.md; typed results are Environment, File, Execution or
`{deleted:true}` as specified below. `OutputPage` = `{chunks:[{sequence,stream:
"stdout"|"stderr",text}],nextCursor:string|null,truncated:boolean}` with <=64 KiB
UTF-8 aggregate and <=64 chunks; chunks contain no invented successful result.

Profiles are operator-provided immutable images with Node/Bun and approved
libraries. No host paths, Docker socket, host credentials or arbitrary image
names are accepted. Environment creation may only narrow the allocated profile.
Modules execute in a retained guest JavaScript worker: deliberate `globalThis`
state survives successive calls and a memory snapshot. Module-local lexical
bindings are not implicitly imported into later modules. Background guest work
does not acquire an external bridge or keep the VM awake after its admitted
execution ends; the host revokes the execution channel at settlement.
The host enforces CPU, memory, process, byte and wall-time bounds. Local outbound
network goes through the host policy; direct access to private services, cloud
metadata, management APIs and other workers is denied. No CMS authority is
inherent in Sandbox and no arbitrary inbound listener is published.

Suspend only with no active execution, open transfer or pending external bridge
call; return BUSY otherwise. At 900 seconds idle, the host fences new work,
flushes guest filesystems, pauses, saves memory/machine plus coherent disk state,
encrypts/authenticates the snapshot and atomically records the completed
generation. Stop compute only after durable confirmation. On failure retain the
last known valid generation; report failure and reconcile remaining compute.
Metadata polling and background guest timers do not reset idle time. Owner work
and explicitly admitted executions do. Long executions have independent limits.

Resume validates owner, selection, quota and backend compatibility, reserves
compute, obtains one fenced incarnation, restores the exact local state, updates
guest time and reattaches a freshly authorized bridge if applicable. External
sockets and browser peers may require reconnection; old credentials/bridge
generations are rejected outside the guest before it can dispatch. Disable
network during restore setup. No clone/fork/rollback API exists in v1. Backend
updates retain compatible restore support or require an explicit reviewed
transition; an incompatible snapshot is not replaced with an empty environment.

## Environment capabilities

### `environments.create` — K/P
- Input: `{profileRef:string<=193, resources:{vcpu:int[1,8],memoryMiB:int[128,16384],diskLimitBytes:int[16777216,17179869184]}, idleTimeoutSeconds:int[60,900]=900}`. Output: `{environment:Environment, job:Job}`; job result Environment.
- Atomically reserve persistent count/disk and active compute, create the owner-bound record and dispatch boot. Allocation may lower hard bounds; invalid profiles refuse before creation. Same key returns the same environment.

### `environments.list` — Q/P
- Input: `Page & {state?:Environment.state}`. Output: `Page<Environment>`.
- Owner-indexed metadata only; never wake, inspect another owner or include raw snapshot locations.

### `environments.get` — Q/P
- Input: `{environmentId:Id}`. Output: `Environment`.
- Read current lifecycle and snapshot metadata without allocating compute. Deleted metadata remains only within retention.

### `environments.update` — K/P
- Input: `{environmentId,expectedRevision,idleTimeoutSeconds:int[60,900]}`. Output: `Environment`.
- CAS-update idle policy within the current allocation; no profile, owner, mount or resource escalation. Preserve running execution deadlines.

### `environments.suspend` — K/P
- Input: `{environmentId,expectedRevision}`. Output: `{environment:Environment,job:Job}`; result Environment.
- Active-only unless the same keyed receipt exists; BUSY for live execution/transfer. Snapshot quota includes temporary creation headroom. No state loss on a refused reservation.

### `environments.resume` — K/P
- Input: `{environmentId,expectedRevision}`. Output: `{environment:Environment,job:Job}`; result Environment.
- Suspended-only; serialize concurrent resumes. Extra errors: `SNAPSHOT_INCOMPATIBLE` (409), `SNAPSHOT_INVALID` (409). Expired/disabled owner cannot restore; no silent fresh boot.

### `environments.delete` — K/P
- Input: `{environmentId,expectedRevision}`. Output: `{environment:Environment,job:Job}`; result `{deleted:true}`.
- Fence the environment, revoke bridge access, terminate executions, then erase disk/snapshots and release confirmed resources. Completion waits for termination; retain an idempotency tombstone, not user data. Failed cleanup remains visible and charged until reconciled.

## Execution capabilities

### `executions.start` — K/P
- Input: `{environmentId,expectedIncarnation:int>=1,code:string<=262144,cwd:Path=".",timeoutSeconds:int[1,300]=60,maxOutputBytes:int[1024,1048576]=65536}`. Output: `Execution`.
- Runs JavaScript ES modules, not host shell commands. Persist code encrypted and dispatch under this owner/incarnation. Active-only, one execution per environment in v1; another owner or stale incarnation cannot enqueue. Spawned guest processes remain in the same limits and termination scope. No token/owner/bridge credentials are accepted in input.

### `executions.get` — Q/P
- Input: `{environmentId,executionId}`. Output: `Execution`.
- Require both associations; report pending/cancelled/uncertain honestly. No automatic replay or VM wake.

### `executions.list` — Q/P
- Input: `Page & {environmentId,state?:Execution.state}`. Output: `Page<Execution>`.
- Indexed owner/environment history; omit retained code and stdout bodies.

### `executions.cancel` — K/P
- Input: `{environmentId,executionId,expectedRevision}`. Output: `Execution`.
- Mark cancelling, revoke that execution bridge and terminate its complete guest process scope. Terminal cancelled requires confirmed stop; upstream mutations may still have completed. Repeated same-key cancellation returns the same record.

### `executions.output` — Q/P
- Input: `{environmentId,executionId,cursor?:string<=2048,maxBytes:int[1,65536]=32768}`. Output: `OutputPage`.
- Bounded retained stdout/stderr with gap/truncation indicators. An expired cursor returns EXPIRED; never refill by rerunning code. Outputs are untrusted data and may contain owner business data.

## Filesystem capabilities

### `files.list` — Q/P
- Input: `Page & {environmentId,path:Path="."}`. Output: `Page<File>`.
- Active-only metadata for one directory, no recursive walk. Suspended returns `ENVIRONMENT_SUSPENDED` (409); get metadata never wakes implicitly.

### `files.stat` — Q/P
- Input: `{environmentId,path:Path}`. Output: `File`.
- Active-only, beneath-root lookup; links/reserved paths return INVALID_INPUT. Digests may use a bounded cached index invalidated by guest modifications, never stale authorization.

### `files.read` — Q/P
- Input: `{environmentId,path,offset:Bytes=0,maxBytes:int[1,65536]=32768,expectedDigest?:Digest}`. Output: `{file:File,text:string,nextOffset:Bytes|null}`.
- Active-only UTF-8 file slice; `NOT_TEXT` (422) for invalid encoding. Read a consistent version, refuse digest mismatch, avoid splitting a UTF-8 code point. Binary data uses download.

### `files.write` — K/P
- Input: `{environmentId,path,text:string<=65536,expectedDigest:Digest|null}`. Output: `File`.
- Active-only atomic complete-file replacement; null means create-only. Require an existing directory and quota reservation, serialize against guest filesystem access where required; concurrent modification returns REVISION_CONFLICT. Partial temporary bytes are cleaned and accounted.

### `files.upload` — K/P, binary input
- Input: `{environmentId,path,expectedDigest:Digest|null,digest:Digest,contentLength:int[0,16777216],content:binary}`. Output: `File`.
- Stream to a private temporary file, verify declared length/digest, then atomically replace under the same create/CAS rule. Interrupted or refused uploads leave the previous file intact. No archive extraction or path inference.

### `files.download` — Q/P, binary output
- Input: `{environmentId,path,expectedDigest:Digest,maxBytes:int[1,16777216]}`. Output: binary `application/octet-stream`, bounded by maxBytes.
- Active-only; pin a consistent file generation and transfer lease. Refuse oversize before starting where size is known; terminate on excess and release handles. Range resumption is not implicit.

### `files.move` — K/P
- Input: `{environmentId,from:Path,to:Path,expectedDigest:Digest}`. Output: `File`.
- Atomic same-workspace file rename, destination must be absent. No directory moves, links or cross-environment operation in v1; refuse concurrent source changes.

### `files.remove` — K/P
- Input: `{environmentId,path,expectedRevision}`. Output: `{removed:true}`.
- Active-only delete of one file or empty directory. Root/reserved entries and recursive deletion are refused. Serialize with executions/transfers; quota release follows confirmed removal, not requested removal.

## Required evidence

Test a second installation of the same Provider, a different Provider, another
instance, removed/rotated credentials, guessed IDs and foreign cursors across all
20 operations. Test symlink races, output floods, subprocess termination,
forbidden network destinations, idle snapshot/restore, snapshot corruption,
disk/memory coherence, double resume, host crash and stale incarnation. Memory
restore tests include a live JS variable and a file; external command tests
prove restoration never replays a completed CMS mutation.
