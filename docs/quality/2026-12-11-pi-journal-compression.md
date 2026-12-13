# Pi journal compression and continued six-page trial

Recorded on 2026-12-11 (Europe/Paris). This follows the receipt-retention and
image-provenance work in [the earlier report](2026-12-11-pi-receipt-retention.md).
This is local trial evidence, not production acceptance.

## Lossless private journal storage

The active Pi journal approached its original 4 MiB JSON persistence bound while
the task still had material visual gaps. Context summarization preserves the full
SDK audit history, so it does not reduce this storage requirement.

`agent/engines/piCodec.ts` now opts only Pi journals into a versioned gzip/base64
payload encoding before encryption. `PrivateRecords` accepts an injected codec;
its other callers retain their exact existing raw encoding and behavior. Binding
validation still happens after decryption/decoding, and the same indexed owner,
instance, ID and revision CAS predicates apply. The session itself retains its
exact `ulvia-pi-session/v1` fields and full history.

The codec accepts the exact bound JSON envelope of the current baseline and the
explicit `ulvia-pi-payload/v1` encoding. Compressed fields, encoding, advertised
size and SHA-256 digest are mandatory. Unknown/malformed encodings never fall
back or repair state. A streaming decoder stops if output exceeds the advertised
size, which is independently capped at 32 MiB. Canonical base64, exact decoded
size and the digest are verified before parsing the bound state. Both successful
and refused streams are destroyed. The existing 4 MiB stored-record admission
and 4 MiB `agents.eventBytes` reservation remain unchanged.

This increases useful retained history through compression; it does not establish
unlimited storage or indefinite history retention. The 8192-entry session bound,
32 MiB decoded memory bound and actual operator quotas remain explicit. A future
segmented archive is a separate design if tasks need to exceed these bounds.

Actual five-iteration measurement, before encryption, on the live journal:

| Measure | Observed value |
| --- | --- |
| Original JSON | 4109638 bytes |
| Versioned compressed representation | 1253730 bytes |
| Encoding | 32.9–39.1 ms |
| Decoding | 17.3–35.9 ms |
| Round trip | Exact bytes on all five iterations |

A compatible graceful reload preserved the active run, workspace image, Provider
pin and unrelated Pages. The actual persisted row afterward contained 1266986
encoded bytes and decoded exactly 4164287 bytes at revision 2531. Its owner and
instance binding and the same run ID were independently verified. No quota limit
was raised, no journal entry was deleted and no CMS action was replayed.

## Tests and verification scope

Evidence under `artifacts/agent-lab/validation/`:

- `journal-codec-unit.log`: two tests, 16 assertions. Exact byte preservation,
  strict envelope validation, dishonest size/digest, truncated data, unknown
  encoding, noncanonical base64 and decompression-bomb refusal.
- `journal-codec-native.log`: five tests, 77 assertions. A real SDK history larger
  than 4 MiB saves/reloads through Mongo using the same single 4 MiB reservation;
  stale CAS and ciphertext substitution across owner/instance refuse. Existing
  Pi isolation and receipt-quota proofs also pass. Incompressible oversized
  writes still refuse without changing retained state.
- `journal-codec-composition.log`: 81 tests passed, five native-only skips,
  1008 assertions for the runtime composition callers.
- `journal-codec-check.log`: all ten static stages passed.
- `journal-codec-measurement.log` and `journal-codec-live-proof.log`: actual
  storage/CPU measurements and versioned encrypted persistence proof.

The model bridge remains cohesive at slightly above 180 lines: keeping admission,
retained response matching and stream completion in one function is clearer than
splitting its state transition merely for the size advisory.

Two complete verification attempts must not be reported as a clean final gate.
`vision-verify.log` began before the final codec change and has a source-archive
failure from concurrent edits; its focused archive recheck passed afterward.
`final-pi-verify.log` suffered three timeouts while the two heavy campaigns ran
concurrently. Its obsolete Docker build was cancelled before it launched native
CMS fixtures, using an exact PID/command/tag guard. The active application was
not signalled. The older campaign was allowed to finish its isolated journeys.
A clean final verification must run alone on frozen sources; no timeout was
relaxed and no product test was bypassed.

## Model trial and actual remaining work

The local runtime now has a distinct `development-astra` model profile, using
`gpt-6-astra`, advertised by its actual Codex catalogue. The original
`development-codex`/`gpt-6-sol` profile remains unchanged, so old inference
references are not redefined. The local default changed after checking active
leases; a subsequent metadata audit covered all four local instances and found
no other active conversation. This changes the shared test runtime's default,
not an instance contract or production deployment.

The same run therefore contains a mixture of Sol and Astra inferences; this is
an operational continuation, not a controlled model-quality benchmark. No free
model endpoint or server-side API credential was supplied or configured. Monetary
usage remains unknown for the Codex development adapter.

Run `9acee235-1d59-41ef-86e7-b4ccd2b66dcb` continues in the same private
conversation and workspace. Collections 1.7.0 and 1.8.0 were admitted and upgraded
through ordinary local capabilities. At the last observation, 1.9.0 was being
published/planned; its installation is not inferred from that progress message.
The agent imported the two exact literary-prize images and acknowledged the
previous overlapping cover/layout defect. The homepage, news grid and all four
article Pages have received edits, but independent captures still show material
gaps, including missing source media on History/Statutes, incomplete news cards,
and homepage proportions. Twelve anonymous navigation clicks passed again at
1440/390 without overflow or JavaScript errors. Those checks do not prove faithful
reproduction. Final all-six source/target comparison and current readback remain
required before marking the task complete.

## Later observations (23:48 UTC)

The older `vision-verify.log` finished: all its native acceptance stages passed,
including system upgrade/rollback, Forms crash recovery, publication/availability,
Edge and both real TLS journeys. Its overall exit remains 1 because of the one
source-archive test failure recorded above. It is not a clean final verification
of the later source. The redundant `final-pi-verify.log` stopped at its guarded
cancelled Docker build, with the three prior unit timeouts retained in its log.

The agent's first-screen comparisons repeatedly counted six news cards where the
independent full-page reference has ten. Browser 1.3 screenshots cover a viewport;
there is no full-page/scroll capability in that selected release. The host
instructions now explain that distinction, request taller supported viewports
(up to 4096 pixels), prohibit inferring whole-document completeness from a first
screen, and require honest reporting of unseen sections. Related read/capture/
image steps should be batched in one JavaScript execution. This is a prompt
correction using existing capabilities, not a claim that full-page Browser
capture has been implemented. Runtime composition tests still pass (81 tests,
1008 assertions); the new instruction must be activated by compatible reload.

Independent later captures show a materially improved literary-prize article:
correct group photo, cover on the opposite side, no overlap, centered heading and
article card. The homepage now has a full-width collage, green event cards and
small portrait at the right of the green president section. It still lacks news
cards and the shared footer differs. History and Statutes remain insufficient.
The task is therefore still active; these improvements do not complete all six
requested reproductions.

The three timed-out cases were rerun without another heavy verification and with
their original deadlines: `serialized-timeout-recheck.log` passed all ten tests
in the two affected files, 42 assertions. The two system-plan cases took 4479 ms
and 4276 ms against their unchanged 5000 ms deadlines. Viewport-instruction
composition tests passed again (81 tests, 1008 assertions), and
`viewport-check.log` passed all ten static stages. A compatible runtime reload
activates these instructions without changing the Provider selection.
