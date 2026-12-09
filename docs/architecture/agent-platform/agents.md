# `ulvia/cms.agents` — 23 proposed capabilities

Status: proposed first release `1.0.0`. Every capability uses `access: admin`,
guard I and [shared protocol](policy.md). Configuration is instance-wide;
conversations, messages, runs, attachments and artifacts are private to the
verified administrator who created the conversation. Another instance admin is
not automatically its reader. No Provider/system actor can enter through these
administrative APIs. Background execution uses host-owned retained scope, not
an externally callable impersonation flag.

## Records and configuration

`Config` = `{revision,enabled,defaultModelRef:ModelRef|null,instructions:string
<=32768,tools:{javascript:boolean,browser:boolean,browserEvaluate:boolean},
allowedCapabilities:[{contractId:string<=193,capabilityId:string<=128}][<=256],
allowedWebOrigins:string[<=32],runLimits:{maxSeconds:int[1,1800],maxSteps:
int[1,200],maxContextTokens:int>=1,maxOutputTokensPerStep:int[1,32768],
maxCostMicrounits:Bytes},retentionSeconds:int>=0}`. Operator tool profiles set
immutable hard restrictions; admin choices can only narrow them and allocations.
All fields are explicit persisted state. Initial provisioning writes enabled
false, null model, empty capabilities/origins and complete bounded settings;
configuration must select an allowed ready model before enabling inference.

`Conversation` = `{id,revision,title:string<=160,state:"ready"|"running"|
"deleting"|"deleted",createdAt,updatedAt,activeRunId:Id|null,workspaceState:
"absent"|"creating"|"active"|"suspended"|"failed",modelRef:ModelRef|null}`.
No Sandbox IDs, bridge credentials or other users' subject IDs are exposed.
`ContentPart` = `{type:"text",text:string<=65536}` or `{type:"attachment",
attachmentId:Id,digest}`; message content <=128 KiB and <=16 parts.
`Message` = `{id,conversationId,sequence:int>=1,role:"user"|"assistant"|"tool",
createdAt,parts:ContentPart[],runId:Id|null,status:"accepted"|"complete"|
"interrupted"}`. Tool content is sanitized bounded observations, never a secret
or raw hidden reasoning. Retained internal prompts are encrypted and not listed.

`Run` = `{id,conversationId,revision,state,createdAt,updatedAt,deadlineAt,
modelRef,configRevision,policyRevision,stepCount,usage:{inputTokens:Bytes|null,
outputTokens:Bytes|null,costMicrounits:Bytes|null,settlement},error:{code,message}
|null,uncertainty:{stepId,kind,inspectionRequired:boolean}|null}`. States:
queued/running/cancelling/succeeded/failed/cancelled/suspended/uncertain.
Model/profile revision is fixed per run; current policy can still revoke further
steps. At most one active run and one JS execution per conversation in v1.

`Attachment` = `{id,conversationId,filename:string<=255,mediaType:string<=128,
sizeBytes,digest,createdAt,expiresAt}`; accepted bytes <=16 MiB and current
allocation. Content is untrusted; no host extraction or model parsing merely
because a MIME type claims safety. `Artifact` has the same metadata plus
`runId`, `kind:"file"|"image"|"report"`. Output is explicitly exported from the
workspace through an owner-checked bounded copy; no public links or automatic
Files publication. Durable CMS publication uses ordinary granted Files calls.

## Execution and capability bridge

One logical agent configuration exists per instance. Conversation workspaces are
distinct; dormant instances have no permanent model process. Agents consumes
Sandbox, Browser and LLM through approved requirements. It installs/exposes the
same discovery/call conventions as the HTTP SDK: search, help/describe,
documentation and call. Internal adapters use GatewayInvoker in the trusted host
or admitted network capabilities between Providers; no feature executor/store
is callable directly from generated code. The external SDK remains supported.

The host retains the verified original invocation, user alias/resolution scope,
instance, owner installation, run ID and exact implementation/binding pins in an
encrypted run record before effects. A runtime-owned continuation authority
resolves that identity against current Access and current run state, never an
arbitrary user ID from a worker. It issues/revalidates short-lived call authority
per step, restricted to the run's reviewed capability set and input policies.
This must be implemented and tested before any real generated-code CMS call;
existing 15-second root delegation is not a conversation credential. No user
subject is inferred from provider identity or a persisted administrator label.

Effective authority = current user rights AND current instance selections/grants
AND approved Provider requirements AND operator/instance/task tool restrictions.
The default deny set includes Hosting/Control administration, raw credentials,
Agent configuration/recursive run creation and Sandbox/Browser management through
the generic business facade. Those tools have separately bound adapters. Discovery
metadata never grants execution. Signed backend invocation evidence remains
mandatory for durable workers. A remote consumer needs ordinary admitted
authority; it cannot ask the host continuation port to impersonate an arbitrary
user. Do not expose a private continuation HTTP endpoint as a shortcut.

Before each model/tool step and recovery, recheck current administrator activity,
configuration, resource policy and run cancellation; terminate on revocation.
Bridge channels bind run, environment and incarnation. Restore fences all old
channels before allowing outbound work. The snapshot contains no durable CMS
PAT or model key. Browser login state and business data in memory remain private
encrypted data. A compromised environment must still face the same host checks.

Commit step intent before effects and completion after confirmed outcome. Stable
idempotency keys derive from run/step for keyed CMS commands. Never rerun an
uncertain non-idempotent step or an unconfirmed browser submission. Filesystem/
memory restore must reconcile pending external intents before JS continues; if
that cannot be proven safe, fence the bridge and mark the run uncertain. Context
compaction uses bounded summaries and artifact refs, retaining the original task
and outstanding effects; it cannot invent receipts, authority or verified success.

## Instance configuration

### `configuration.get` — Q/I
- Input: `{}`. Output: `{configuration:Config,effectiveLimits,availableTools:[{name,enabled,reason?:string<=256}]}`.
- Return current local settings plus effective ceilings, not keys or unrelated model deployment details. No other user's conversations.

### `configuration.update` — K/I
- Input: `{expectedRevision,configuration:Config without revision}`. Output: configuration.get shape.
- Validate model availability/entitlement, explicit allowlists and budgets before CAS. Enabling without prerequisites returns CONFIGURATION_REQUIRED (409). Narrowed permissions apply to later steps; expanded permissions require a new run and never broaden one already accepted.

## Conversations and messages

### `conversations.create` — K/I
- Input: `{title:string<=160,modelRef?:ModelRef}`. Output: `Conversation`.
- Bind current administrator as owner; reserve count, record selected allowed model, create no active Sandbox until needed. Disabled Agent returns STATE_CONFLICT.

### `conversations.list` — Q/I
- Input: `Page & {state?:Conversation.state}`. Output: `Page<Conversation>`.
- Current administrator's indexed list only; no all-admins override.

### `conversations.get` — Q/I
- Input: `{conversationId}`. Output: `Conversation`.
- Ownership check before metadata lookup/response; do not wake workspace.

### `conversations.update` — K/I
- Input: `{conversationId,expectedRevision,title:string<=160}`. Output: `Conversation`.
- Rename only; does not change owner, model of active run or execution authority.

### `conversations.delete` — K/I
- Input: `{conversationId,expectedRevision}`. Output: `{conversation:Conversation,cleanupPending:boolean}`.
- Fence new work, cancel active run and schedule complete owner-data cleanup including backing Sandbox/Browser resources. Deleting persists until confirmed; retain only required accounting/audit and payload-free tombstones under policy.

### `messages.send` — K/I
- Input: `{conversationId,expectedRevision,parts:ContentPart[1..16]}`. Output: `{message:Message,run:Run}`.
- Atomically append message, reserve the run slot, freeze per-run ceilings and enqueue with verified origin. BUSY if another run is active; refusal appends no message. Validate attachment ownership/digests and current config. Same key yields one message/run; model/tool work starts only after durable dispatch intent. LLM reserves actual step cost/tokens separately; Agent does not double-reserve that money as a second cluster charge.

### `messages.list` — Q/I
- Input: `Page & {conversationId}`. Output: `Page<Message>`.
- Sequence seek over retained visible transcript; summaries and prompt internals are not exposed as messages. Bounded content slices use explicit truncation/artifact refs.

## Runs and events

### `runs.get` — Q/I
- Input: `{conversationId,runId}`. Output: `Run`.
- Validate association; pending/uncertain work is not reported as completed. No automatic wake or retry.

### `runs.list` — Q/I
- Input: `Page & {conversationId,state?:Run.state}`. Output: `Page<Run>`.
- Owner/conversation-indexed summaries, no hidden prompt or tool payload dump.

### `runs.cancel` — K/I
- Input: `{conversationId,runId,expectedRevision}`. Output: `Run`.
- Revoke bridge first, cancel queued/model/browser/JS work and settle known reservations. Cancelled requires confirmed local stop; retain uncertain external effects and upstream charges honestly. Keep workspace for later conversation use unless deletion requested.

### `runs.resume` — K/I
- Input: `{conversationId,runId,expectedRevision,resolution?:{stepId,inspectionRefs:Ref[1..8]}}`. Output: `Run`.
- Only suspended/recoverable/uncertain runs. Reauthorize and reacquire required active slots under current limits; cumulative step/token/cost budgets and unsettled reservations survive resume. Inspect authoritative receipts/state for uncertain effects; caller-provided text cannot declare success. UNSAFE_REPLAY (409) when no safe reconciliation exists. Do not silently switch model or replay browser actions.

### `events.list` — Q/I
- Input: `{conversationId,runId,cursor?:string<=2048,maxBytes:int[1,65536]=32768}`. Output: `{items:[{sequence,createdAt,type,data}][<=100],nextCursor:string|null,earliestCursor:string|null,terminal:boolean}`.
- Closed types: message.delta `{messageId,text}`, step.started `{stepId,toolName}`, step.finished `{stepId,outcome,artifactIds}`, run.state `{state,error?}`, usage `{inputTokens,outputTokens,costMicrounits,settlement}`. No hidden reasoning/raw keys. Retain <=8 MiB per run and policy; expired cursors report gaps, never reconstructed fake events. Polling does not keep a Sandbox awake.

## Attachments, artifacts and workspace

### `attachments.upload` — K/I, binary input
- Input: `{conversationId,filename:string<=255,mediaType:string<=128,digest,contentLength:int[0,16777216],content:binary}`. Output: `Attachment`.
- Private immutable verified upload, retained-byte reservation and cleanup on interruption. Explicit bounded copy to Sandbox/LLM later; never implicit model parsing or public publication.

### `attachments.list` — Q/I
- Input: `Page & {conversationId}`. Output: `Page<Attachment>`.
- List only owner/conversation input metadata; no workspace inspection/wake.

### `attachments.download` — Q/I, binary output
- Input: `{conversationId,attachmentId,expectedDigest,maxBytes:int[1,16777216]}`. Output: binary `application/octet-stream`.
- Check association and immutable digest, hold/release bounded stream lease.

### `attachments.remove` — K/I
- Input: `{conversationId,attachmentId,expectedDigest}`. Output: `{removed:true}`.
- BUSY while pinned by a live run. Redact old transcript references as unavailable instead of silently pointing them at different bytes.

### `artifacts.list` — Q/I
- Input: `Page & {conversationId,runId?:Id}`. Output: `Page<Artifact>`.
- Owner-scoped exported results only; no arbitrary list of Sandbox files or raw snapshots.

### `artifacts.download` — Q/I, binary output
- Input: `{conversationId,artifactId,expectedDigest,maxBytes:int[1,16777216]}`. Output: binary admitted media type.
- Pin generation and enforce size; browser UI renders active/untrusted content in an isolated viewer or attachment download, never same-origin executable HTML.

### `artifacts.remove` — K/I
- Input: `{conversationId,artifactId,expectedDigest}`. Output: `{removed:true}`.
- Refuse active transfer/pinned result; release confirmed retained bytes. Never delete an independent CMS Files resource that was explicitly published earlier.

### `workspace.get` — Q/I
- Input: `{conversationId}`. Output: `{state,revision,lastActivityAt:Date|null,idleTimeoutSeconds,diskBytes,snapshotBytes,restoreFailure:{code,message}|null}`.
- Sanitized backing workspace metadata; no Sandbox identifiers, snapshot access, wake-up or credentials. Owner remains the Agent installation underneath.

### `workspace.reset` — K/I
- Input: `{conversationId,expectedRevision}` matching workspace.get's revision. Output: `{conversation:Conversation,cleanupPending:boolean}`.
- BUSY while a run/transfer is active. Fence and destroy backing workspace/session, preserve transcript and separately retained attachments/artifacts. Next execution gets a fresh environment only after confirmed cleanup; this is explicit reset, not failed-restore fallback.
