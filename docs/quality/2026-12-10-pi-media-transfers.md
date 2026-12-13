# Pi workspace media transfer validation — 2026-12-10

This is implementation evidence from the persistent agent lab worktree. It does
not establish that the six-page AELF reproduction is visually complete or that
the checkout is production-ready.

## Binary capability bridge

Agent JavaScript can save a binary query response with the fourth call argument
`{ downloadTo: "/workspace/file.jpg" }`. A binary upload capability accepts
`{ uploadFrom: "/workspace/file.jpg", contentType: "image/jpeg" }`. These options
use the selected capability's ordinary input, delegation and validation. They do
not create or complete a Files upload session automatically.

The host holds at most four private transfer handles and 8 MiB per run. One file
is bounded to 4 MiB, each raw chunk to 64 KiB, and handles expire after 60 seconds.
Each handle binds the contract, capability and exact JSON input. Chunk handling
rechecks task authority. Only the complete upload reaches the Gateway, after a
length and SHA-256 check. Download destinations stay under `/workspace`; partial
files are removed and existing files require explicit overwrite. Handles and
bytes are not persisted in model activity; guest code can still print its own
files, so these are transport/privacy bounds rather than protection from its owner.

The host prepends a trusted, bounded file SDK to execution source. User code is
limited to 8192 characters per execution to leave room inside Sandbox's 16384
character admission. Recovery strips only the exact known preamble before
comparing the original proposal; it never submits a recovered operation.

Evidence:

- `media-focused.log`: 16 tests passed, one native history test skipped.
- `media-native.log`: a real microVM round-tripped 262147 bytes in 15 bridge
  frames; digest and bytes matched, and exactly one upload was dispatched.
- `browser-asset-tests.log`: 11 tests passed, covering public proxy enforcement,
  transfer bounds, owner isolation, stale epochs and revoked access.
- `browser-asset-native.log`: the Browser VM downloaded the actual public AELF
  logo (16271 JPEG bytes); loopback, metadata and IPv6 loopback destinations
  were refused. This proof did not mutate CMS content.

Logs are under `artifacts/agent-lab/validation/`; native proof scripts are under
`artifacts/agent-system/pi/long-task/`.

## Explicit contracts and continuation

Browser 1.2 adds `assets.read`, an owner/epoch-checked binary query for public
raster images. It runs inside the existing Browser VM through its public-only
proxy, with no cookies or credentials, at most three redirects and a 15-second
lease. PNG, JPEG, WebP and GIF are allowed; SVG and document types are refused.
Browser 1.1 remains an exact retained immutable admission.

Agents 2.0.1 versions changed published recovery documentation. The exact
installed Agents 2.0 admission is captured and verified for retained execution;
it is not silently replaced at the same coordinate. Local Provider manifest
2.9 selects the new versions through the reviewed system transition.

A running Pi session still refuses a changed Provider pin. A new authorized run
may rebind a closed journal to its current reviewed Provider. Pending inference,
ready proposals and unresolved tool effects prevent that transition. An old
uncertain invocation requires the owner's ordinary `runs.acknowledge`, after
independent resource inspection; the old uncertain history remains unchanged.
The Mongo proof covers foreign acknowledgements, instance/owner isolation,
concurrent CAS and the acknowledged new-run path (17 assertions).

The observed `install-collection` refusal was independently checked: AELF stayed
at version 1.0.0, revision 1 and the original digest. Only Installations 2.0.1's
specific `INVALID_STATE` / `ALREADY_INSTALLED` refusal is classified as a
correctable pre-write refusal. Other versions, codes and contracts remain
conservative. The agent must use plan/apply collection upgrade, not replay install.

## Mounted trial and observed remaining gap

The reviewed local transition completed on `agent-pi.localhost:18800`, selecting
Browser 1.2 and Agents 2.0.1 under Provider manifest 2.9. Business-state hashes
before/after matched; other instance metadata, collections and Pages were retained.
The ordinary owner acknowledgement closed only the previous invocation's gate.
The same conversation started run `e5c94cf8-d424-42d9-b1d8-2470bbf63eef` with the
existing private workspace. It independently planned/applied collection 1.0.1,
then read version 1.0.1, revision 2 and its expected digest.

The runtime check passed all ten stages. The UI was checked at 1440 and 390 px:
no JavaScript errors, no document overflow, one composer, visible model/call
statistics and no global token ceiling. Native Mongo covered the journal
continuation separately. Regression tests passed 78 tests, with two native tests
skipped in that invocation. Full verification is still running; its initial
execution-plan test expected 47 capabilities before the new Browser query.
The expected inventory is now 48 and the isolated corrected test was rerun.
This is not yet a clean complete `verify` result.

A stopped local inference in the new run recovered automatically under the same
run ID. Its exact old response remained unapplied and the conservative accounting
marker was retained. A simple observer initially mistook the short failed state
for a terminal stop; the observer now waits for coordinator reconciliation.

The agent's selected literary-prize photo is an actual JPEG of 6932726 bytes.
Its Browser query correctly rejected the 4 MiB limit, but presented the failure
as `CORE_UNAVAILABLE`, misleading the agent into believing the service was down.
The next iteration must distinguish an oversized source from infrastructure
failure and expose an explicit bounded image representation option. A separate
native VM prototype normalized that 5184 × 3456 source into 1440 × 960 JPEG bytes
of length 322539, with no CMS mutation. That prototype is not yet an admitted or
mounted capability. The full six-page reproduction still lacks imported images
and validated visual fidelity; neither page count nor continuing execution is
completion evidence.

## Browser 1.3 implementation and native proof (22:06 UTC)

The next implementation is now Browser 1.3 under local Provider manifest 2.10.
It is not yet selected in the live Pi instance: that instance is still running
the Browser 1.2 trial, and its active task must not be rebound mid-invocation.
Agents stays at the exact 2.0.1 admission. Browser 1.1 and 1.2 snapshots are
retained in `compatibility/archived/browser-media.json` without changing their
canonical bytes.

`assets.read.maximumWidth` (64–2048) explicitly requests a JPEG representation.
Original reads remain limited to 4 MiB. Representation reads accept at most
16 MiB of source bytes, check 32 megapixels, preserve aspect ratio, do not
upscale, cap height at 4096 and flatten transparency onto white. Decoding uses
an empty network-disabled Chromium context inside the Browser VM. The complete
fetch/normalization lease is bounded; context cleanup runs after success,
refusal or cancellation. The private destination proxy remains unchanged.
Expected image refusals now map to `INVALID_INPUT`, with static corrective
messages naming SIZE, PIXELS, DECODE, MEDIA_TYPE, HTTP_STATUS, REDIRECT_LIMIT or
URL. The public error shape remains `{message}`; unexpected guest/network
errors stay private and localized. There is no new arbitrary error-data channel.

Evidence for the final source/image:

- `raster-check-final.log`: ten static stages passed.
- `raster-focused-final.log`: six tests, 74 assertions, including the actual
  Provider error formatter's preservation of actionable copy and secret removal.
- `raster-version-rechecks.log`: 13 tests, 540 assertions for current pins,
  native system-plan semantics and execution-plan admission.
- `raster-browser-native-final.log`: exact native backend/image proof. The public
  logo was read; the 6932726-byte photo refused with SIZE without conversion and
  became 322539 JPEG bytes with maximumWidth 1440. Three private destinations
  refused. No CMS mutation occurred.
- Immutable Browser image: `image-72f7fd7516e453cb`, under
  `artifacts/agent-platform/browser-image/`.
- `raster-assets-extract.log`: seven assertions for preparation of identical
  sealed native binaries and refusal of mismatched existing binaries. Preparation
  no longer overwrites retained root-owned/read-only Firecracker/jailer files.

The initial complete verification is still running as an older snapshot, with
known stale version/pin assertions (now corrected in focused tests). Source
iteration overlapped its later native fixtures, so its native results cannot
prove the final 2.10 build. A fresh complete `verify` on frozen final sources is
required. Do not report the old suite as clean or current.

Intermediate public rendering was independently checked while the agent worked:
12 navigation clicks passed at 1440/390, no overflow or JavaScript errors. All
pages now show the imported logo; the literary-prize Page has a relevant imported
book cover. Other editorial images and faithful homepage composition remain
incomplete. Original screenshots were preserved in `target-before-media`;
intermediate screenshots are not final fidelity acceptance evidence.

The live long-task journal measured 2778886 bytes with 581 entries after more
than 100 execution steps. It still fits its explicit 4 MiB persistence admission;
this measurement is not a proof of indefinite unbounded history retention.
