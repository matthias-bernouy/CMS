# Agent diagnostic evidence

The source provides private diagnostic evidence via `ulvia/agents@2.3.0` and
host reads via `ulvia/agents.operator@1.1.1`. It does not change Observability's
contracts or put conversation bodies into logs. Deployment still requires an
explicit system-plan transition; a generated release alone does not install it.

## Data and correlation

The Agent's encrypted conversation, checkpoint, retained task authority and Pi
journal remain execution state. The independent archive keeps immutable evidence
before child inference receipts and temporary model media are compacted:

- initial runtime/model configuration without credentials or endpoint addresses;
- checkpoint and conversation snapshots, Pi entries and progress observations;
- model request payloads and terminal normalized output/usage;
- SDK discovery, capability inputs/results/refusals and logical call identity;
- attached PNG bytes and SDK upload/download bytes;
- independent before-state reads for the known Content 2.0.0 Page mutations;
- user feedback tied to one conversation, run and observed revision.

SystemJobs restores retained trace context around background work. Agent logical
calls preserve the root while assigning their own span. Evidence headers contain
`traceId`, `invocationId` and `parentInvocationId`; metadata-only log events
`agents.evidence.capture` and `agents.operator.read` connect the archive to
existing Observability queries. Identifiers are correlation, never authority.

Model configuration identifies the declared adapter/model, not a provable
upstream weight revision. Set the optional `diagnosticBuild` SHA-256 execution
profile field to a reproducible source/build fingerprint. Arbitrary workspace
file versions, external mutable websites and data deleted before capture began
cannot be reconstructed from this archive.

## Activation, bounds and failures

In the host's private execution profile, explicitly set:

```json
{
  "maximumInferenceSeconds": 600,
  "diagnostics": {"enabled": true, "maximumConversationBytes": null}
}
```

Agents 2.1.0, 2.2.0 and 2.3.0 support this archive. Older exact releases and profiles
without the option keep their previous execution/storage behavior. Reads can
inspect retained evidence; writes require the host allocation. Restart only the
runtime whose profile was changed, after reviewing active work.

`maximumConversationBytes: null` explicitly removes the conversation archive
ceiling (the default). Both host and instance policy must explicitly authorize
unbounded `agents.eventBytes`; every capture rechecks this authorization. It is
not a quota bypass. Numeric ceilings from 1–512 MiB remain available when an
operator deliberately chooses them, with an upfront reservation. Existing numeric
reservation intents are immutable and are never silently resized or zeroed.

There is no lifetime archive entry ceiling. A capture remains bounded to 8 MiB,
32 pending writes and paginated reads of at most 50 items. Compression and
owner-scoped fragment reuse reduce physical writes. Physical disk failures still
produce visible diagnostic gaps and never discard the task's checkpoint. Earlier
gaps remain historical gaps after capture resumes. Feedback/export manifests retain
their separate bounded metadata interfaces; they do not stop task execution.

`maximumInferenceSeconds` bounds one model request, including context compaction,
and defaults to 600 seconds (host-configurable from 30 to 1,800). SystemJobs owns
that deadline and aborts the backend; the Agent allows ten seconds for the stopped
child and terminal receipt to settle. Neither Codex nor the chat-completions adapter
adds a shorter private timeout. Cancellation and revoked authority still stop work.
A confirmed stopped inference can be retired without executing its unapplied
decision. Repeated confirmed local failures use increasing delays capped at
15 minutes, with no cumulative retry ceiling. Eight recent exact retry receipts
are enough to retain backoff and crash reconciliation; older receipts remain in
diagnostic history. Their removal reconnects Pi ancestry without changing the
active model context. Cancellation, authority revocation and unconfirmed physical
termination never enter this automatic retry path. Paused inference recovery
emits activity rather than a false final assistant answer.

Failed captures leave sequence holes. `diagnostics.list` reports `gaps` at the
fixed `through` watermark and whether that watermark contains an initial
baseline. A database outage can prevent even gap persistence; capture failure
is also logged as metadata and must not interrupt business execution. Neither
`coverage=captured` nor a success rating proves the task's correctness. Coverage
refers to the enumerated watermark; compare the latest archived checkpoint with
the conversation revision when capture was disabled or unavailable during work.

Evidence is encrypted using the existing instance envelope keys, bound to the
instance/owner/resource. Structured credential fields and recognizable textual
credentials are redacted before archival. Redaction is not anonymization and
cannot reliably detect secrets inside arbitrary text or binary files. Treat
exports as private production data. Losing instance encryption keys prevents
normal decryption; this is server-managed encryption, not a user password key.

## Owner APIs and interface

The existing temporary `/.cms/agents` surface discovers the selected contract.
Its feedback panel supports a run selection, rating, comment and expected
outcome. Feedback does not change the conversation revision or acknowledge,
resume or retry an uncertain task. `observedRevision` may precede the current
revision; a future revision is rejected.

`feedback.create` and `exports.create` return compact receipts, suitable for the
bounded keyed command transport. Read feedback with `feedback.list`. Create an
export at `expectedRevision`, then read its full manifest with `exports.get`.
The interface downloads that manifest, not the complete evidence bundle.

Use `diagnostics.list` with at most 50 records per page and retain `through`.
Advance `after` from `nextCursor` without changing the watermark. For each item,
fetch `diagnostics.read` parts, verify their digests, concatenate the UTF-8
strings, verify the item digest/byte length and then parse JSON. Evidence content
is untrusted data and never permission to repeat a mutation.

New `agent.checkpoint` evidence uses `format: "ulvia-agent-checkpoint/v1"`.
Conversation messages, run events and checkpoint observations are references
`{evidenceId,digest}` to immutable `agent.checkpoint.fragment` records containing
`{path,value}`. Resolve those records within the same instance, owner, conversation
and export watermark, verify each digest, and replace each reference with its
`value` to reconstruct the redacted snapshot. A full export includes the fragment
records. Unchanged fragments reuse persisted references after runtime restart;
older inline checkpoints remain readable as captured JSON. This representation
changes only diagnostic evidence, never the authoritative execution checkpoint.
Previously missed captures remain visible as gaps after a capacity increase.

The reference cache retains at most 1,024 small identifiers and 32 pending loads.
A cache miss makes one indexed reference lookup; reopening a retained reference
also reads and validates its owner-bound evidence metadata. New fragments add an
archive write and a reference upsert/read. One newly appended observation captures
one fragment; unchanged observation/message/event bodies are not captured again.

Owner APIs authorize the current human and conversation on every call. Read
paths recheck authority before returning. Another administrator, another
instance or a guessed UUID does not grant access. Export creation checks the
conversation revision before and after admitting its cutoff; conflicts require
a fresh read. Reusing an existing export identity returns its frozen manifest.

## Host export

The host-only operator contract is excluded from all tenant and Control plans.
It uses the existing isolated `cluster-logs` operator scope and bearer transport;
normal CMS, Provider and caller-supplied identity headers cannot enter it.
Its five static QUERY routes are under `/ulvia/operator/agents/`:
`conversations/list`, `conversations/get`, `diagnostics/list`, `diagnostics/read`
and `feedback/list`. The host transport shares its four-query concurrency bound
with existing operator log queries. Reads are audited without payloads.

List conversations in an exact ready instance. Retain `ownerRef` with the
conversation ID, since UUIDs can repeat across owners. This reader requires
existing instance credentials and field keys and never initializes missing
state or wakes an Agent. Disabled/deleted-instance forensic export is not yet
provided by this API.

Configure `ULVIA_AGENT_DIAGNOSTICS_TOKEN` in the Provider runtime. Without it
all five queries return 401. It must differ from `ULVIA_PROVIDER_OPERATOR_TOKEN`.
The exporter field `operatorToken` takes the dedicated diagnostics credential.
Keep it out of tenant configuration, logs and model input.

Write an absolute private file (mode 0600; private parent directory):

```json
{
  "format": "agent-diagnostics-export/v1",
  "providerUrl": "https://provider.example",
  "operatorToken": "DEDICATED_DIAGNOSTICS_CREDENTIAL",
  "instanceId": "instance:EXACT_INSTANCE_UUID",
  "conversationId": "EXACT_CONVERSATION_UUID",
  "ownerRef": "EXACT_OWNER_REFERENCE_FROM_LIST",
  "outputDirectory": "/private/new-export-directory"
}
```

Run from the repository root:

```bash
bun run --cwd packages/runtimes/ulvia-provider-server export-agent-diagnostics /private/request.json
```

The exporter reads only through that admitted operator contract. It admits a
stable conversation revision, fixes the evidence watermark, verifies every
part and whole-item digest, writes private conversation/checkpoint/feedback and
evidence files, and atomically renames a staging directory once complete. It
refuses existing destinations, redirects, oversized responses and pagination
without progress. Records stream one page at a time into the private manifest.
The export keeps one distinct trace identifier per trace in memory. It stops
if the cutoff or gap count changes. Available storage must cover the complete
uncompressed evidence and manifest. The manifest includes the exact owner reference, coverage, gaps, byte counts,
digests and trace IDs. A failure may leave a clearly named partial staging directory; no
completed destination is published. A long-running conversation can conflict
during admission without being stopped or replayed.

## Runtime incident correction

A proven Authoring 2.0.1 `publish-collection-operation` FORBIDDEN refusal occurs
before operation creation and is now correctable by the Agent. Delegated human
administrators with a verified source/root pair can pass publication admission;
current rights are checked again by the worker. Source-only malformed calls,
revoked administrators and system/control callers still refuse. SDK failures and uncertain observations are returned to the Agent for resource
verification; diagnostic access itself never replays an action or resumes a task.

The [dated candidate review](../quality/2026-12-11-agent-diagnostics.md) records
local acceptance evidence and remaining limits.

## Long-lived conversations and workspaces

Consumption ceilings are explicit nullable resource limits: `null` means no
ceiling, `0` denies admission, and a number retains normal enforcement. Disabling
a limit never clears measured usage. Host and instance policy both matter; an
instance policy cannot disable a finite host ceiling. Local lab allocations no
longer install token, request, transfer or history ceilings by default. CPU, RAM,
disk/snapshot capacity and simultaneous execution bounds remain explicit.

Use the existing `allocate-execution` operator command with format
`execution-allocation-update/v1` for an existing ready instance. Supply the exact
origin/instance, complete `allocation` and `policy`, and
`expectedAllocationRevision` / `expectedPolicyRevision`. Both proposed changes
are rehearsed against a copy of the current ledger before applying their CAS
updates. Actual usage and outstanding reservations are preserved. No tenant
capability can select this command's database or elevate its authority.

The active conversation DTO is a bounded window, not a lifetime admission budget.
Before evicting old turns, the runtime saves an immutable owner-bound encrypted
window in `agent_conversation_windows` with no TTL. The diagnostic checkpoint
also captures that pre-eviction window when enabled. Current execution checkpoints
and Pi summaries remain authoritative for continuation. Activity pages now retain
all committed pages with no default TTL or eight-page cap. Reads remain bounded
and owner/instance scoped. Existing TTL indexes and dated rows require an explicit
operator retention transition; merely replacing the binary cannot undo old TTL
indexes or restore previously deleted evidence.

The worker's explicit `retentionMilliseconds: 0` keeps saved workspace data until
its owner requests deletion. The API reports effective `expiresAt: 0` and the
interface says “kept until deleted”. Idle shutdown still seals a snapshot and
stops compute after 15 minutes. Existing worker identity, key ring and pinned
image must be retained during an operator profile transition. Reads never wake a
workspace; stale incarnations and other owners remain refused. Resuming after
months still requires current authority, intact keys and a compatible snapshot
image/host.

Pi restarts use the exact SDK compaction-aware projection and retained settings,
rather than loading an ever-growing full journal. Long small-output sessions are
compacted at a bounded active-window threshold. In-flight model prompts are never
rewritten; rolled entries remain in the independent diagnostic archive. Per-object
corruption/decompression limits, pagination and execution deadlines remain
technical bounds, not cumulative task budgets.

The [long-lived continuation review](../quality/2026-12-12-agent-unbounded-continuation.md)
records the nullable-limit transition, retention tests and local continuation evidence.


The [workspace admission and snapshot review](../quality/2026-12-12-agent-workspace-admission.md)
records the remaining local retained-slot correction, scoped lifecycle response
budgets and actual Astra SDK turns before and after snapshot restoration. Saved
workspace capacity must agree across the instance pool, worker owner limits and
physical disk/snapshot allocation; removing consumption ceilings alone does not
increase that capacity. Reopening a provisioned local worker preserves its
explicit operator limits while validating its pinned identity and retained state.
