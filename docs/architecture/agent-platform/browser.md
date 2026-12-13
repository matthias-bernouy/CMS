# `ulvia/browser` — 20 proposed capabilities

Status: proposed first release `1.0.0`. Every capability uses `access: admin`,
guard P and the [shared protocol](policy.md). All sessions, uploads, captures,
downloads, jobs and cursors belong to the verified site/source installation.
Browser may consume Sandbox with its own installation identity; it cannot attach
to a consumer's environment just because that consumer knows its ID.

## Data types and isolation

`Viewport` = `{width:int[320,4096],height:int[200,4096],deviceScaleFactor:1|2}`.
`Session` = `{id,revision,state,epoch:int>=1,createdAt,updatedAt,lastActivityAt,
idleTimeoutSeconds,viewport,locale:string<=64,theme:"light"|"dark",currentUrl:
string|null,pageCount:int[0,8],pendingJobId:Id|null}`. States: creating/active/
suspending/suspended/resuming/closing/closed/failed. Do not expose backing
sandbox IDs, debugging URLs, cookies, passwords or host paths.
`File` = `{id,kind:"upload"|"download"|"capture",filename:string<=255,
mediaType:string<=128,digest,sizeBytes,createdAt,expiresAt,sessionId:Id|null}`.
`BrowserJob` is Job with kind and typed result: Session, Observation, File or
`{closed:true}`. Input-only uploads are immutable; output captures/downloads are
private expiring artifacts, not automatic Files publications.

`Observation` = `{sessionId,epoch,url,title:string<=1024,nodes:[{ref,role,name,
text?,value?}],nextCursor:string|null,truncated:boolean}`. Maximum 200 nodes,
64 KiB serialized per response; redact password values and authorization data.
Node refs bind session/page/epoch and are invalid after navigation, restore or
relevant DOM replacement. Observation cursors cannot select another page/owner.
V1 exposes one current page; a popup is blocked with an explicit diagnostic
unless a later admitted version adds page-selection semantics. Hard page count
is eight for internal browser processes and bounded transient pages.

The host enforces network rules on navigations, redirects, DNS results,
subresources, service workers, WebSockets and browser-side fetch; a URL string
check is insufficient. No host loopback, metadata, cluster admin, raw file URL,
arbitrary browser flags, external debugging port or host extension. CMS access
uses the Agent bridge where appropriate; Browser never receives ambient CMS
administrator cookies. Explicitly acquired site sessions stay inside their owner
and encrypted snapshot. Browser traffic can expose data to visited sites, so
task policies restrict destinations and sensitive outbound transfers as needed.

Default idle suspension is 900 seconds with no active action/job/transfer. Native
Chromium sandbox stays enabled inside the outer isolation. Local memory restore
does not guarantee that a remote login or socket remains valid. Resume allocates
a new epoch; queued actions targeting an old epoch are refused. Session actions
serialize, and Browser jobs keep their backing Sandbox active until settlement.

## Document capture

### `documents.capture` — K/P
- Input: `{bundleId:Id,bundleDigest:Digest,entryPath:Path,logicalOrigin?:string<=2048,viewport:Viewport,locale:string<=64,theme:"light"|"dark",mode:"viewport"|"full-page"|"element",selector?:string<=512}`. Output: `{job:BrowserJob}`; result `{file:File,width,height,browserVersion:string<=128,documentDigest,diagnostics:string[<=32]}`.
- Upload a deterministic ZIP manifest/bundle through files.upload first. Browser validates <=256 entries, <=32 MiB expanded total and <=8 MiB per file, decoded relative paths, duplicate names, compression ratio <=100 and no links. Path uses Sandbox's path rules. Entry must exist; element mode requires selector, other modes reject it. Capture max 16384 pixels per dimension, PNG <=4 MiB. No external network or published preview URL; serve supplied bytes only. logicalOrigin is a canonical HTTP(S) origin for resolving bundled absolute references, never network authority; default is synthetic. Immutable refs pin consumed inputs; timeout/missing resources are explicit errors, never blank-success captures. Job deadline <=60 seconds and instance limit.

## Session lifecycle

### `sessions.create` — K/P
- Input: `{viewport,locale:string<=64,theme:"light"|"dark",idleTimeoutSeconds:int[60,900]=900}`. Output: `{job:BrowserJob}`; result Session.
- Reserve browser/session and backing Sandbox quotas before boot. Start at about:blank without inherited cookies or network credentials. Consumer cannot pick a backing environment or network profile.

### `sessions.list` — Q/P
- Input: `Page & {state?:Session.state}`. Output: `Page<Session>`.
- Metadata-only indexed owner list. Polling does not wake or reset idle time.

### `sessions.get` — Q/P
- Input: `{sessionId}`. Output: `Session`.
- Read lifecycle without observing a live page or restoring compute.

### `sessions.update` — K/P
- Input: `{sessionId,expectedRevision,idleTimeoutSeconds:int[60,900]}`. Output: `Session`.
- Narrow/update inactivity behavior within allocation. Profile, owner, proxy, cookies and privileges cannot be changed through this call.

### `sessions.suspend` — K/P
- Input: `{sessionId,expectedRevision}`. Output: `{job:BrowserJob}`; result Session.
- Active and quiescent only. BUSY if navigation, download or action is running. Persist Browser and backing Sandbox coherently; no compute release before durable confirmation.

### `sessions.resume` — K/P
- Input: `{sessionId,expectedRevision}`. Output: `{job:BrowserJob}`; result Session.
- Suspended-only, current ownership/quota/compatibility required. Advance epoch, recreate external control channels and invalidate old node refs. SNAPSHOT_INCOMPATIBLE/INVALID match Sandbox errors.

### `sessions.close` — K/P
- Input: `{sessionId,expectedRevision}`. Output: `{job:BrowserJob}`; result `{closed:true}`.
- Fence actions, cancel jobs and dispose cookies, worker memory and backing snapshot. Expiring explicitly retained output files follow their own retention. Confirmed cleanup releases resources.

## Page operations

### `sessions.navigate` — K/P
- Input: `{sessionId,expectedEpoch:int>=1,url:string<=4096,waitUntil:"domcontentloaded"|"load"="domcontentloaded",timeoutSeconds:int[1,60]=30}`. Output: `{job:BrowserJob}`; result Observation.
- Active-only, one navigation at a time; permit HTTP(S) under host policy, no userinfo. Recheck each redirect/resolution. Advance epoch before old handles can execute. A timeout does not assert that the destination never received the request.

### `sessions.observe` — Q/P
- Input: `{sessionId,expectedEpoch,cursor?:string<=2048,maxNodes:int[1,200]=100}`. Output: `Observation`.
- Active-only bounded current DOM/accessibility observation. No arbitrary selectors over every frame, unbounded HTML dump, wake-up or automatic screenshot. Return STALE_TARGET (409) for stale epoch.

### `sessions.act` — K/P
- Input: `{sessionId,expectedEpoch,action}`. Output: `{job:BrowserJob}`; result `{session:Session,observation:Observation}`.
- Closed action union: click `{targetRef,button:"left"|"right"}`, fill `{targetRef,text:string<=16384}`, select `{targetRef,values:string[1..16]}`, press `{targetRef,key:string<=64}`, scroll `{deltaX:int[-4096,4096],deltaY:int[-4096,4096]}`, setFiles `{targetRef,fileIds:Id[1..8]}`. Validate target/page/epoch and uploaded-file ownership before action. One action per job, no claimed transactional batch; no automatic retry after uncertain website effects. Text is sensitive retained input.

### `sessions.evaluate` — K/P
- Input: `{sessionId,expectedEpoch,code:string<=32768,timeoutMs:int[1,5000]=1000}`. Output: `{job:BrowserJob}`; result `{valueJson:string<=65536,truncated:boolean,epoch}`.
- JavaScript runs only in the current page realm, never Node/host automation context. Bound serialization and execution; page networking stays behind the same external policy. DOM mutations invalidate observation refs. Browser termination handles code that cannot be interrupted safely. This capability may be excluded from a consumer's approved requirements.

### `sessions.screenshot` — K/P
- Input: `{sessionId,expectedEpoch,mode:"viewport"|"full-page"|"element",targetRef?:string<=256}`. Output: `{job:BrowserJob}`; result `{file:File,width,height}`.
- Element requires current targetRef; reject it for other modes. Enforce the capture dimensions/4 MiB PNG ceiling. No output exposed through public URLs.

## Private file exchange

### `files.upload` — K/P, binary input
- Input: `{filename:string<=255,mediaType:string<=128,digest,contentLength:int[0,16777216],content:binary}`. Output: `File`.
- Owner-bound immutable upload for document bundles or explicit file input. Verify bytes before finalization; untrusted MIME/filename grants no executable privilege or host path.

### `files.list` — Q/P
- Input: `Page & {sessionId?:Id,kind?:File.kind}`. Output: `Page<File>`.
- Owner-indexed metadata; no browser wake or directory traversal. Filtering by a foreign session returns NOT_FOUND.

### `files.download` — Q/P, binary output
- Input: `{fileId,expectedDigest,maxBytes:int[1,16777216]}`. Output: binary `application/octet-stream`.
- Owner and immutable generation checked before opening a stream. Browser website downloads are capped during receipt, cancelled on excess, and finalized only when complete.

### `files.remove` — K/P
- Input: `{fileId,expectedDigest}`. Output: `{removed:true}`.
- Refuse BUSY while a job pins input/output. Remove one artifact, never a site session or backing snapshot. Quotas release after confirmed deletion.

## Job control

### `jobs.get` — Q/P
- Input: `{jobId}`. Output: `BrowserJob`.
- Retrieve typed result/status/error, not raw worker handles. No polling wake-up.

### `jobs.list` — Q/P
- Input: `Page & {sessionId?:Id,state?:Job.state}`. Output: `Page<BrowserJob>`.
- Indexed owner history, summaries omit result bodies and sensitive action inputs.

### `jobs.cancel` — K/P
- Input: `{jobId,expectedRevision}`. Output: `BrowserJob`.
- Request cancellation; confirm terminated local work before cancelled. A submitted form or request may already have affected a website; mark uncertain when required. Never automatically repeat a click, fill submission or script.

## Capture migration and evidence

Preserve Content examples.capture, pages.capture and Authoring
capture-prepared-example as caller-facing domain APIs unless compatibility
review requires an explicit new release. Runtime adapters upload the prepared
document, call documents.capture, poll with a bound and stream the image back
into their existing private artifact store. They finally remove transient Browser
uploads/output. Test transferred volume, exact assets/digests, locale/theme,
viewport, refusal cleanup, no external fetch, owner isolation, SSRF redirects,
download bounds, stale targets and restore of a session without action replay.
