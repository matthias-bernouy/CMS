# `ulvia/llm` — 12 proposed capabilities

Status: proposed first release `1.0.0`. All capabilities have `access: admin`;
guards and [shared protocol](policy.md) are mandatory. This contract provides
inference, not an Agent, tool executor, secret store or cluster administrator.

## Deployments, model metadata and request types

An operator configures immutable deployment profiles through runtime composition:
profile ID/revision, upstream/self-hosted endpoint, exact model identifier,
credential reference, tokenizer/counter, supported inputs/tools, timeout,
pricing revision/currency and network policy. Environment reads and adapter
selection remain runtime-owned. Secrets resolve through injected protected
services, never model input, tenant files, model responses or log fields.
First release has no tenant/Control capability for creating endpoints, returning
API keys or uploading model weights. Changing a profile creates a new revision;
Control explicitly changes allowed model refs through Hosting allocations.

`ModelRef` = `{id:string<=193,revision:int>=1}`; `Model` = `{ref:ModelRef,
label:string<=128,availability:"ready"|"unavailable"|"disabled",contextTokens:
int>=1,maxOutputTokens:int>=1,supports:{text:boolean,images:boolean,tools:boolean,
streaming:boolean,cancellation:boolean},supportedParameters:string[<=16],
pricing:{revision,currency,inputMicrounitsPerMillionTokens,
cachedInputMicrounitsPerMillionTokens:Bytes|null,outputMicrounitsPerMillionTokens},
limits:{maxMediaItems,maxTools,maxRequestBytes}}`. Endpoint, key references,
operator network topology and raw upstream errors are excluded. Metadata comes
from an operator-verified profile, not a model's self-description. An open-weight
license, inference cost and interchangeable API are separate properties.

`Message` is a closed union: system/user `{role,parts:Part[1..32]}`; assistant
`{role:"assistant",parts:Part[0..32],toolCalls:ToolCall[0..32]}`; tool
`{role:"tool",toolCallId:string<=128,content:string<=65536,isError:boolean}`.
`Part` = `{type:"text",text:string<=65536}` or `{type:"image",mediaId:Id,digest}`.
System messages may contain text only. ToolCall = `{id:string<=128,
name:string<=128,argumentsJson:string<=65536}`. Validate complete ordering and
matching IDs; malformed JSON or fabricated prior results refuse before dispatch.
Tool = `{name,description:string<=2048,inputSchema:closed JSON schema<=16384
bytes}`; at most 32, nesting <=16, total serialized request <=2 MiB. Message
count <=128. Dynamic authority is never encoded as an unverified tool argument.

`Request` = `{id,revision,state,modelRef,createdAt,updatedAt,deadlineAt,
usage:{inputTokens:Bytes|null,cachedInputTokens:Bytes|null,outputTokens:Bytes|null,
source:"provider"|"measured"|"unavailable",costMicrounits:Bytes|null,
settlement:"reserved"|"settled"|"unresolved"},error:{code,message}|null,
result:Result|null}`. States follow Job. Result = `{parts:Part[],toolCalls:
ToolCall[],finishReason:"stop"|"tool-calls"|"length"|"refused",truncated:boolean}`;
output text <=1 MiB and per-tool arguments <=64 KiB, both also token-bounded.
Raw chain-of-thought, internal provider reasoning and credentials are not output.

`Media` = `{id,mediaType:"image/png"|"image/jpeg"|"image/webp",digest,sizeBytes,
width:int[1,4096],height:int[1,4096],createdAt,expiresAt}`. Max 16 megapixels and
16 MiB encoded; decode under resource limits and reject malformed media. Media
ownership is source Provider installation, not merely an instance-wide ID.

Reserve model slots, request-rate budget, input/max-output tokens and conservative
cost before dispatch. Model, policy, price and message digest are pinned per
request; subsequent steps use current policy again. Require a supported token
counter/conservative bound and enforceable upstream max output. If hard budget
enforcement cannot be supported, refuse that deployment rather than claiming a
guaranteed ceiling. Provider outages/timeouts can leave billing unresolved;
unknown never means zero and cancellation is not a refund. Settled token fields
can remain null with explicit source unavailable. No provider command retry or
automatic fallback to a different model after uncertain upstream dispatch.

## Catalogue

### `models.list` — Q/(I or P)
- Input: `Page & {requires?:{images?:boolean,tools?:boolean,streaming?:boolean}}`. Output: `Page<Model>`.
- Return only model revisions allowed by this instance's current allocation and narrower policy, including their honest readiness. Filter before pagination; no cluster-wide inventory or inference side effect.

### `models.describe` — Q/(I or P)
- Input: `{modelRef:ModelRef}`. Output: `Model`.
- Unallowed/unknown model is NOT_FOUND. A profile revision must exist exactly; never guess features or silently substitute an upstream alias.

## Inference

### `requests.create` — K/P
- Input: `{modelRef,messages:Message[1..128],tools?:Tool[0..32],toolChoice?:"auto"|"none"|{name:string<=128},parameters:{maxOutputTokens:int[1,32768],temperature?:number[0,2],topP?:number[0,1],stop?:string[<=4]},timeoutSeconds:int[1,300]=120}`. Output: `Request`.
- Validate supported parameters, media ownership/digests, tool schema/name uniqueness and context budget. Reject `MODEL_UNAVAILABLE` (503), `UNSUPPORTED_INPUT` (422), `CONTEXT_LIMIT` (422) or `BUDGET_UNAVAILABLE` (503) before upstream work. Persist encrypted request and reservation with durable intent. Requests produce tool-call proposals only; no Sandbox/Gateway execution and no ownership/instance override field.

### `requests.get` — Q/P
- Input: `{requestId,includeResult:boolean=false}`. Output: `Request` with result omitted unless requested and terminal.
- Recheck ownership before result/receipt access. Pending result is null, not an empty successful answer. Sensitive request messages are never echoed through metadata.

### `requests.list` — Q/P
- Input: `Page & {state?:Request.state,modelRef?:ModelRef}`. Output: `Page<Request>` without result bodies.
- Indexed source-owner history. No cross-Provider prompt/cost enumeration; aggregate instance use is available through Hosting resources.get.

### `requests.cancel` — K/P
- Input: `{requestId,expectedRevision}`. Output: `Request`.
- Queued requests can release confirmed unused reservations. For dispatched requests invoke upstream cancellation if supported, stop local streaming and reconcile consumption; retain unresolved charge reservations. Mark uncertain where dispatch/outcome cannot be established.

### `requests.events` — Q/P
- Input: `{requestId,cursor?:string<=2048,maxBytes:int[1,65536]=32768}`. Output: `{items:Event[<=100],nextCursor:string|null,earliestCursor:string|null,terminal:boolean}`.
- Event = `{sequence:int>=1,type:"text.delta"|"tool.delta"|"usage"|"state",data:bounded typed payload}`. Tool deltas identify call ID/name/argument fragment, usage carries the Usage shape, state carries state/error; text carries only delta text. Aggregate response <=64 KiB, per-request retained events <=8 MiB and allocation; slow consumers receive EXPIRED/gap evidence, never manufactured full streaming. Provider without streaming emits terminal result/state events honestly. Polling is bounded and owner-checked.

## Media transfer

### `media.upload` — K/P, binary input
- Input: `{mediaType:Media.mediaType,digest,contentLength:int[1,16777216],content:binary}`. Output: `Media`.
- Stream/verify before publishing the private immutable ref, inspect actual format/dimensions and reserve retained bytes. No fetching arbitrary URLs, SVG execution or decoder access to host resources.

### `media.list` — Q/P
- Input: `Page`. Output: `Page<Media>`.
- Owner-indexed expiring input metadata only, never another Provider's captures.

### `media.get` — Q/P
- Input: `{mediaId}`. Output: `Media`.
- Metadata lookup; expired media is EXPIRED within tombstone retention. No model invocation or upstream upload.

### `media.download` — Q/P, binary output
- Input: `{mediaId,expectedDigest,maxBytes:int[1,16777216]}`. Output: binary original admitted image MIME type.
- Owner/digest/size check, stream resource lease, cancellation cleanup. No public media URL or upstream credential forwarding.

### `media.remove` — K/P
- Input: `{mediaId,expectedDigest}`. Output: `{removed:true}`.
- Refuse BUSY while a request pins input. Erase retained bytes and release confirmed storage after references settle; no cancellation or fabricated billing change.

## Provider adapters and evidence

Start with a deterministic fake transport for domain tests, then one real
configured deployment. Add the user-selected model families as separate adapters
after verifying their actual endpoints, tool/image behavior, cancellation,
pricing/metering and licenses. No current model availability or cost is asserted
by this plan. Keep provider quirks below the normalized contract boundary;
unsupported parameters refuse rather than disappear. Test malformed proposals,
duplicate call IDs, output floods, context overflow, media decompression limits,
private-ref theft, concurrent budget reservation, period rollover, stale prices,
disabled models, cancellation races, missing usage and upstream uncertain sends.
