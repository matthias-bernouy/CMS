# Authority, allocations, quotas and shared capability conventions

Status: proposed. See [scope and inventory](README.md). Nothing here adds a new
CMS role, historical credential flow or currently executable capability.

## Trust and guards

All 81 new capabilities use `access: admin` plus a mandatory domain guard.
The current Gateway separately authorizes Provider actors; an admin declaration
does not make a machine caller an administrator or a tenant caller an operator.

| Guard | Required verified authority |
| --- | --- |
| `C` | Current administrator of the persisted, ready Control instance; reject Provider/system/delegated substitutions, as Hosting does today. |
| `I` | Current local administrator, same instance; reject Provider and system calls. Agent conversations additionally belong to that administrator. |
| `P` | Verified source installation in this site, enabled and currently granted the exact capability through approved manifest requirements. Reject direct user and anonymous calls, including direct administrators. |

P derives ownership only from verified `(siteId, sourceInstallationId)`, never
request input, destination `providerId`, a route parameter or a resource ID.
For all reads, lists, receipts, cursors, events, writes and recovery, enforce this
owner before accessing business data. A foreign or absent owned object returns
the same `NOT_FOUND`; a missing source identity returns `FORBIDDEN`. There is no
automatic ownership transfer when an installation is removed/replaced. Credential
rotation within the same enabled installation preserves ownership. Control quota
visibility exposes resource accounting, not conversation text, files or snapshots.

## Protocol and DTO conventions

- One admitted `http` binding per capability, all inputs strict closed objects.
  Route = prefix plus capability ID with dots replaced by slashes. Prefixes:
  `/hosting`, `/sandbox`, `/browser`, `/llm`, `/agents`. Example:
  `ulvia/sandbox` `environments.create` uses `POST /sandbox/environments/create`.
  These are Provider bindings; callers resolve selected routes through Gateway.
- `Q`: query, synchronous, `QUERY` with JSON body, success 200; no business
  mutation, wake-up or automatic command replay. Stream queries have binary
  output. `K`: command, synchronous, keyed, `POST`, success 200. Its
  `Idempotency-Key` is required outside business input; no automatic retries.
  All calls are marked sensitive. Reads have private/no-store representations.
- A K start operation commits a domain job and durable dispatch intent, returning
  its handle immediately, following the domain-run pattern. It does not pretend
  that a finished browser action or model answer is available. SDK
  `execution: operation` is not also layered around the same domain job. Use
  injected host worker/lease infrastructure rather than a second transport queue.
- Keyed scope = owner/administrator + exact contract/capability + key. Bind a
  canonical input digest; differing input returns `IDEMPOTENCY_CONFLICT`.
  Reauthorize before receipt lookup and return the same resource ID on replay.
  Retain tombstones for the documented replay window (initially 7 days); expired
  resources return `EXPIRED`, never silently rerun their old effects.
- `Id` = opaque UUID; `Revision` = integer >= 1; `Date` = UTC ISO timestamp;
  `Digest` = `sha256:` plus 64 lowercase hex characters; `Bytes` = nonnegative
  safe integer. `Ref` includes owner-checked ID and immutable digest when content
  is consumed later. Unannotated `*Id` fields use Id, expectedRevision uses
  Revision, expectedDigest uses Digest; local DTO names take their file's defined
  shape. No raw local paths or remote fetch URLs replace a Ref.
- `Page` input = `{cursor?: string<=2048, limit?: int[1,50]=20}`; output =
  `{items: T[<=50], nextCursor: string|null}`. Cursors are authenticated, expiring,
  bound to owner, filters and policy generation. Lists use indexed seeks, no
  unbounded counts or hidden full scans. Pages are <=256 KiB serialized.
- `Change` = `{expectedRevision: Revision}`. Mutations with Change use CAS;
  stale state returns `REVISION_CONFLICT`. `Job` = `{id, kind, state, revision,
  createdAt, updatedAt, deadlineAt, resourceId?, error?:{code,message},
  result?:typed-terminal-value}`. States: queued/running/cancelling/succeeded/
  failed/cancelled/uncertain. Message <=2048 characters; no technical secret.
- Starts return `{job: Job}` or the named domain record. Domain `get/list`
  capabilities and cancellation return the same owner-checked record. A failed
  job retains its safe terminal error; it is not a successful business result.
- Binary upload is one admitted streaming binary property plus metadata fields,
  hard-capped at 16 MiB per call; output is bounded JSON metadata, not retained
  bytes in an idempotency receipt. Downloads stream with the caller's byte cap
  and release leases on EOF/cancel/error. Existing Gateway transport/rate bounds
  still apply; changes to their current fixed bounds require explicit review.

## Errors and refusal effects

Every capability declares `INVALID_INPUT` (422), `FORBIDDEN` (403), `NOT_FOUND`
(404), `REVISION_CONFLICT` (409), `IDEMPOTENCY_CONFLICT` (409), `EXPIRED` (410),
`QUOTA_EXCEEDED` (429), `RATE_LIMITED` (429), `BUSY` (409), `STATE_CONFLICT`
(409) and `CORE_UNAVAILABLE` (503), with `{message}` and an optional bounded
`retryAfterMs` on 429. Entries add domain errors. Unused common errors can be
removed when final schemas prove they are unreachable; they must never be
invented from a transport failure. Gateway failures retain their declared layer.
Retryable: rate/busy/unavailable and revision conflicts after fresh inspection;
this never authorizes automatic command replay. Invalid/foreign/expired/key
conflicts are not retryable unchanged. Refusals leave business state unchanged;
bounded audit, refusal counters and worker cleanup remain permitted.

## Allocation schema and enforcement

`Allocation` is closed and fully persisted: `{enabled, agents, sandbox, browser,
llm, transfers, retention, accountingPeriod}`. Each numeric ceiling is a safe
nonnegative integer, zero disables that resource; there is no implicit infinity.
`accountingPeriod` specifies a UTC monthly anchor. Allowed model/profile IDs are
explicit immutable references, not untrusted endpoint names.

| Group | Required fields |
| --- | --- |
| agents | maxConversations, maxConcurrentRuns, maxMessagesPerConversation, maxAttachmentsPerConversation, maxArtifactsPerConversation, maxRetainedTranscriptBytes, maxRetainedEventBytes, maxRunSeconds, maxStepsPerRun, maxContextTokens, maxAttachmentBytes, maxArtifactBytes |
| sandbox | maxEnvironments, maxActiveEnvironments, maxVcpuPerEnvironment, maxMemoryMiBPerEnvironment, maxPidsPerEnvironment, maxFilesPerEnvironment, maxDiskBytes, maxSnapshotBytes, maxRetainedExecutions, maxRetainedExecutionBytes, maxExecutionSeconds, maxIdleSeconds |
| browser | maxSessions, maxActiveSessions, maxJobs, maxConcurrentJobs, maxFiles, maxPagesPerSession, maxJobSeconds, maxDownloadBytes, maxArtifactBytes |
| llm | allowedModelRefs[<=128], maxRetainedRequests, maxRetainedMediaBytes, maxRetainedEventBytes, maxRequestsPerMinute, maxConcurrentRequests, maxInputTokensPerPeriod, maxOutputTokensPerPeriod, maxInputTokensPerRequest, maxOutputTokensPerRequest, maxCostMicrounitsPerPeriod, currency |
| transfers | maxUploadBytesPerCall, maxDownloadBytesPerCall, maxBytesPerPeriod |
| retention | conversationSeconds, jobSeconds, artifactSeconds, suspendedEnvironmentSeconds |

`InstancePolicy` has the same limit dimensions, explicit enabled flags and an
allowed-model subset. All tenant values must fit current allocation and host
hard limits; reject an exceeding update, do not silently clamp it. Idle default
is 900 seconds; operators must supply a compatible allocation or leave the
service disabled. Retention and quotas are distinct: retained bytes count while
sleeping. Instance quotas aggregate every Provider, user, worker and service.
Avoid double counting Browser-owned backing sandboxes: charge VM/disk/snapshot
dimensions once to Sandbox, and browser-session dimensions once to Browser.
Retained-byte fields are aggregate instance ceilings, not per-file allowances;
counts also bound zero-byte files, empty records and pending jobs. Browser's
artifact ceiling includes input uploads and downloads. Encrypted metadata,
execution source and logs have explicit retained accounting and retention; no
unbounded side store is exempt merely because it is not a workspace file.

Before effects, reserve atomically against current allocation/policy revisions,
concurrent reservations and settled usage. Bind reservation to owner, job,
incarnation and deadline; settle measured usage, release only confirmed unused
capacity. Expired worker leases do not prove compute stopped. Reconcile fencing
and actual termination before reallocation. LLM reserves input plus maximum
output and a conservative price bound; unknown usage stays outstanding pending
reconciliation. Track compute/storage separately from monetary model budgets.

Reduced limits stop new admissions immediately. Existing runs normally drain
under their admission ceiling, while a designated security disable revokes bridges
and requests cancellation immediately. Every subsequent allocation uses the new
revision. Hard operator termination is explicit and audited; it cannot fabricate
successful cancellation or settled upstream billing. Network policy and model
removal take effect on subsequent calls, even inside an admitted run. No tenant
API resets counters or edits measured consumption. A missing allocation fails
closed; provisioning writes an explicit complete record, never a read-time fix.

## Hosting additions — six capabilities

All live in `ulvia/cms.hosting`; existing capabilities remain unless a reviewed
new major release changes their schemas. `AllocationRecord` = `{instanceId,
revision, allocation:Allocation, updatedAt}`; `Usage` = `{instanceId, period,
measuredAt, allocationRevision, gauges, settledCounters, reservedCounters,
unresolvedCounters, cost:{currency, settled, reserved, unresolved}, completeness}`.
No prompt, filename, cookie, secret, snapshot ID or workspace ID is included.
Gauge keys mirror the allocation's resource dimensions, with numeric measured
values for retained counts/bytes, active slots, reserved vCPU and memory MiB.
Period counters additionally include transferred bytes, input/cached-input/output
tokens, execution milliseconds, vCPU-milliseconds and MiB-milliseconds. Each
measurement reports its timestamp and completeness; unknown values are null,
never zero. Currency is an operator-supported three-letter uppercase code;
microunits mean one millionth of that currency. Reject mixed-currency model
allocations in v1 rather than inventing exchange rates. Enforced quotas cover
managed backends with trusted accounting adapters; an arbitrary remote Provider
cannot claim an enforced allocation merely by self-reporting consumption.

### `allocations.get` — Q/C
- Input: `{instanceId: Id}`. Output: `AllocationRecord`.
- Read one hosted instance's allocation; unknown instance is NOT_FOUND.

### `allocations.update` — K/C
- Input: `{instanceId, expectedRevision, allocation:Allocation, reductionMode:"drain"|"disable"}`. Output: `{allocation:AllocationRecord, reconciliationId:Id|null}`.
- CAS against operator ceilings; invalid models or impossible limits refuse before mutation. Drain respects existing admissions; disable fences new work and schedules cancellations. Storage overage is reported and blocks growth, not arbitrary private-file deletion.

### `usage.get` — Q/C
- Input: `{instanceId, period?: string<=64}`. Output: `Usage`.
- Return a stored bounded accounting projection, explicitly marking lag or unresolved upstream billing; no synchronous scan of all tenant resources.

### `usage.list` — Q/C
- Input: `Page & {period?: string<=64}`. Output: `Page<Usage>`.
- Seek over hosted instances/accounting projections; no tenant-content access or secret resolution.

### `resources.get` — Q/I
- Input: `{period?: string<=64}`. Output: `{allocation:AllocationRecord, policy:{revision,value:InstancePolicy}, effectiveLimits, usage:Usage}`.
- Instance is fixed by verified scope, not an input instanceId. Return only this instance's allowances, local choices and aggregate consumption.

### `policy.update` — K/I
- Input: `{expectedRevision, policy:InstancePolicy}`. Output: `{revision, policy, effectiveLimits}`.
- May narrow limits/models and disable local services, never raise cluster ceilings. Reject stale or over-allocation values. Invalidate admission caches; do not broaden existing run tool scopes.
