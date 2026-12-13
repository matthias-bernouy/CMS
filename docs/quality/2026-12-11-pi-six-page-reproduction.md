# Local Pi six-page reproduction trial

Recorded on 2026-12-11. This is local functional evidence, not production release
acceptance or an unassisted model benchmark. The final frozen-source `bun run verify` campaign completed with exit code zero.
Its unit stage passed 5191 tests with 181 native-only skips. Native capture, Mongo
recovery, monitoring, upgrade/rollback/crash recovery, accounts, Forms, publication,
shared hosting with two Edges, and fresh/restarted TLS all passed. Evidence:
`artifacts/agent-lab/validation/native-compaction-final-verify.log`. The performance
stage checks plans and harnesses; no new performance measurement campaign ran.

## Instance and delivered Pages

- Branch: `codex/instance-agent-lab`.
- Instance: `http://agent-pi.localhost:18800`.
- Conversation: `b1c111ca-40ca-4ba4-8c42-385658b639da`.
- Installed local collection: `aelf-local/aelf-long@1.24.0`.
- Engine: Pi SDK 1.9.0; current transport: development Astra adapter.

The reproduction uses native published CMS Pages and installed Blocs. Public
reference media were imported through the Files/Authoring workflows. It is not a
standalone HTML application substituted for CMS content.

| Route | Preserved Page ID | Revision |
| --- | --- | ---: |
| `/aelf-long` | `01a261b3-a85f-7469-ab3d-e9134d30d495` | 9 |
| `/aelf-long/actualites` | `01a261b3-a941-74ec-857b-1fa836204a70` | 8 |
| `/aelf-long/prix-litteraire` | `01a26181-1238-7781-a89a-05627a9686e4` | 8 |
| `/aelf-long/prix-vocation` | `01a261b3-aa4a-76af-b2a7-ed32a7de5c6f` | 9 |
| `/aelf-long/histoire` | `01a261b3-abb3-74f7-8b99-b252c08c5ee4` | 8 |
| `/aelf-long/statuts` | `01a261b3-acef-77ea-ab0f-d7bdae79502e` | 7 |

The homepage and news index contain ten illustrated cards. The homepage retains
the panoramic image, event list and president section. The article Pages contain
the matching group photo/book cover, four vocation photos, and two historical
scans with following editable prose. Statutes contains all five original scans
in a responsive reader. Both protected Pi proof Pages retain revisions 2 and 3.

## Independent functional acceptance

Evidence is under `artifacts/agent-lab/validation/` and
`artifacts/agent-system/pi/long-task/target-evidence/`.

- `statutes-navigation-final.log`: twelve anonymous desktop/mobile journeys at
  1440/390 px, using actual visible navigation links and opening the mobile menu.
  No JavaScript errors or document overflow were observed.
- `statutes-controls.log`: 22 actual radio selections, including forward/backward
  navigation and arrow keys, across both viewports. Exactly one correct loaded
  scan is visible at each selection; the Page document remains unchanged.
- `projection-events-mobile.log`: a real horizontal wheel scroll moves the event
  container by 340 px while the document remains within its 390 px viewport.
- `six-page-source-links.log` and `six-page-download-signatures.log`: the prize
  buttons match the real source links; GET reads verify two PDF signatures and
  one DOCX ZIP signature. HEAD returned misleading HTML on this source.
- `final-summary-ui.log`: the conversation renders Complete at both sizes, with
  one composer, the Astra label, no JavaScript errors and no document overflow.
- `final-workspace-save.log`: the private workspace is suspended, generation 4,
  retaining files and VM state. Reported snapshot size is 4294987970 bytes;
  this is not a measurement of physical disk blocks or monetary cost.

Full source/target screenshots were also compared independently. These checks
cover the selected six routes, not every route on the original website.

## Context correction during the trial

The first projection correction preserved SDK summaries and recent SDK exchanges,
but provider-reported input usage still described only the bounded transport.
Pi therefore underestimated its much larger retained context and stopped updating
its summary. The agent repeated completed checks and missing-capability searches.

The runtime now uses Pi's append-only context-edit mechanism after a completed
tool turn when the SDK's own size estimate exceeds its compaction threshold.
It appends a neutral untrusted bookkeeping note to the projected tool receipt,
retaining every original part and the original journal. This invalidates stale
usage for Pi's context estimator; billing usage is unchanged. Initial edits are
disabled for a retained in-flight inference or response, preserving exact prompt
reconciliation. User authority and uncertain effects are unchanged.

- `native-compaction-before.log`: the regression fails without this hook.
- `native-compaction-composition.log`: 84 passed, five native-only skips,
  1053 assertions. The new real-SDK regression completes 30 actions with bounded
  summarization and no replay, checking exact mocked provider accounting.
- `native-compaction-live-measurement.log`: five measurements on a copy of the
  approximately 10 MB journal take 1.7–7.7 ms; one idempotent edit is appended,
  with no model request, database write or change to the original journal.
- The real restored session creates a new 10347-character summary at
  2026-12-11T02:19:29Z. Its `tokensBefore` value is an SDK estimate, not billed
  input. The final reporting turn then succeeds in one host decision.

That final turn had a narrower report-only request and operator test results.
It proves live summary renewal and clean completion, not a controlled comparison
of autonomous site-building efficiency before and after the patch.

## Local maintenance and remaining limits

The original monthly fixture limit of 1000 LLM requests refused a new request
after 999 settled calls plus outstanding reservations. Only this test instance's
request-count limit was aligned to its existing token budgets using the operator
CAS workflow. Usage and reservations were preserved; other limits remain finite.

126 confirmed execution receipts from the two closed reproduction trials were
archived encrypted before compaction. Storage reservations fell from 369553408
to 237948928 bytes. The archive is mode 0600; all 126 owner bindings and input,
context and result digests were checked. Full Pi history, unknown reservations,
usage, limits and CMS data were preserved.

This was operator-assisted: fresh Browser sessions and independent full-page
references resolved observation gaps. Browser 1.3 has no click capability; the
agent correctly reported that limitation, while independent Playwright checks
provided the reader interaction evidence. The precise cause of old session
failures is not established by a successful fresh-session comparison.

The rendering is close but not identical: text is condensed, some card heights,
spacing, link colors and metadata differ; navigation is simplified to the six
selected routes. Statutes uses five native radio controls rather than the source
arrows. Pagination and additional source articles are outside this selected scope.

No free-model endpoint has been configured or validated. Model usage mixes
earlier Sol/Astra calls and includes conservative recovery accounting; it is not
a cost benchmark. No production deployment, public distribution publication or merge
occurred.

Further implementation chronology is recorded in the [context projection report](2026-12-11-pi-context-projection.md).
