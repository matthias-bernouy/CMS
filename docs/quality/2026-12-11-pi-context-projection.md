# Pi long-task context projection correction

Recorded on 2026-12-11 (Europe/Paris), after the receipt and journal corrections
in [the retention report](2026-12-11-pi-receipt-retention.md) and
[the compression report](2026-12-11-pi-journal-compression.md).
This is local trial progress, not production acceptance.

## Observed loss of working context

The active run continued executing filesystem inspections but repeatedly lost the
schemas and decisions needed for its next publication. Its durable SDK journal
was intact. The model-visible transcript projection was the faulty boundary:
when short historical messages and labels exceeded its budget, its fallback
collapsed everything except the last exchange. It also excerpted the SDK's
compaction summary. The model's reported input stayed below Pi's automatic
compaction threshold, so retaining the raw journal did not repair the missing
model context.

A read-only comparison used the exact queued local inference and its own journal.
The old actual request contained 27402 characters, no complete SDK summary and
none of the four most recent SDK exchange IDs. The new transcript projection on
that same journal contained 58541 characters, the complete summary and all four
exchange IDs. No additional inference was sent for this comparison.

The corrected projection retains the latest SDK summary, recent exchanges, and
up to four recent JavaScript proposals that reference the SDK, paired with their
actual tool results. This survives long stretches of filesystem inspection. A
proposal is never treated as proof that a capability was dispatched. Large rows
still receive explicit digest-bearing excerpts, older omitted messages retain a
journal digest marker, and the original journal is unchanged. The actual current
task remains separately protected in the host prefix. Synthetic compaction
requests remain projectable and do not receive viewport image attachments.
Summaries, notes, proposals and results remain untrusted observations, not rights.

After compatible activation and recovery, an actual new request measured 49324
characters and contained both the full summary and all four retained exchange
IDs. This intentionally preserves more useful input than the previous broken
fallback; input size alone is not an efficiency improvement. The next steps
published the already prepared collection and launched its reviewed upgrade,
rather than repeating the same filesystem inspections.

## Catalogue refusal diagnostics

Some repeated failures used invented identities such as
`ulvia/cms.collections/get-installed-collection` or the wrong capability alias on
Installations. Their lookup failed before any capability dispatch, but the
workspace received only a generic bridge refusal.

Missing capability metadata and safe Gateway lookup error codes now become a
bounded `WorkspaceBridgeRefusal` naming the requested identities, explicitly
stating that no capability was dispatched, and directing the agent to discovery.
The original resolver error text is never exposed. The bounded validation history
also records the hint. No alias, implicit repair or automatic alternative call
was introduced. Actual post-dispatch errors retain their prior conservative
uncertainty handling, and current rights are still checked before lookup/calls.

## Verification

Evidence under `artifacts/agent-lab/validation/`:

- `projection-composition.log`: 83 passing tests, five native-only skips,
  1041 assertions. The new regression simulates 1000 filesystem exchanges and
  verifies summary/schema/confirmed-result preservation, bounded projection,
  recent evidence and an unchanged original transcript.
- `catalogue-composition.log`: 82 passing tests, 1033 assertions. Missing call,
  describe/help identities and an unselected contract provide safe diagnostics;
  zero calls dispatch, no uncertain write is invented, secret resolver details
  remain hidden and rights revocation still refuses. A valid subsequent call works.
- `projection-check.log`: all ten static stages passed after the final changes.
- `projection-comparison-before.log` and `projection-comparison-after.log`:
  comparisons against actual inference inputs, without a new model probe.

The catalogue tests remain together in the 188-line SDK boundary test file; the
small size advisory is preferable to splitting this related refusal/authority
coverage mechanically. No directory-fanout error was introduced.

The earlier serialized verification passed its entire unit stage (5188 tests,
zero failures), but a later Provider image build caught the catalogue guard's
TypeScript narrowing error introduced during that campaign. The guard was fixed
before activation; composition tests and all ten static checks pass afterward.
That mixed-snapshot campaign is not a clean final proof.

The subsequent frozen-source campaign completed with exit code zero on
2026-12-11: `context-final-verify.log` records 5190 passing unit tests, 181 skips,
zero failures, and the complete native verification sequence. This includes
isolated capture, Mongo recovery, monitoring, system upgrade/rollback/restart,
three Forms migration/crash journeys (546 assertions), instance accounts and
Forms, exact publication, shared hosting with two Edges, and fresh/restarted TLS.
The performance stage validates plans and harnesses; it is not a measurement
campaign. No executable source changed during this campaign.

## One controlled recovery after upstream throttling

At step 226, inference `b2afdd43-3dcd-8c4b-af57-060dfd0ecab5` failed with
a uniquely correlated `rate_limit` diagnostic and a stopped local child. No CMS
tool was dispatched from its response. A read-only official app-server limits
query showed 15 percent in the returned account window and no reached limit;
that observation does not establish the upstream throttle's exact cause.
No reset credit, purchase or owner-notification message was requested.

The production accounting path had already charged its conservative admission
ceiling (512000 input and 32768 output tokens) and retained a 1 MiB receipt.
Operator recovery verified that receipt, discarded only the unapplied inference,
and committed a Pi recovery marker. The entire quota ledger was checked unchanged:
there was no second charge and no unknown foreign reservation was cleared. Exact
usage remains unknown; the ceiling is not reported as measured usage.

The test runtime was gracefully stopped during that maintenance and restarted
with both corrections. The same run, conversation, Provider pin and workspace
remain. This authorizes one continuation after cooldown, not unlimited automatic
rate-limit retries. The operator script is guarded to that exact failed inference.

## Remaining acceptance

The real run progresses again, but the full six-page reproduction remains
incomplete. By step 366, the same run had published ten homepage news cards,
completed the two historical scans, and corrected the shared header/footer.
Independent desktop/mobile navigation still passes, and both protected proof
Pages retain their original revisions. `projection-mobile-elements.log` also
records no broken homepage images or document overflow at 390 pixels.

Those checks do not establish visual acceptance: independent mobile viewport
captures expose overly narrow event cards with clipped text and a navigation
layout different from the reference. Vocation's remaining gallery media are
being integrated. The source Statutes viewer appeared empty in the agent's
Browser, although the independent reference contains five loaded scanned pages;
this discrepancy must be resolved rather than accepted as an empty source.
The live UI check (`projection-agent-ui.log`) passes at 1440/390 pixels and
identifies the development Astra adapter. This long run includes both Sol and
Astra calls, so it is not a controlled model comparison. Neither execution counts
nor successful local publication establishes completion. No production deployment
or merge occurred.

## Later native task progress and local request allocation

The same run subsequently corrected the mobile event cards, added native
retractable menus to the three layout variants, and corrected the mobile article
media order. `projection-navigation-responsive.log` records twelve successful
desktop/mobile journeys using visible links and opening the actual mobile menu.
`projection-events-mobile.log` confirms a real horizontal wheel scroll of 340 px
inside the event list; the document itself remains 390 px wide.

At step 479 the run ended with a pre-admission refusal: the Pi fixture's original
monthly limit was 1000 LLM requests, with 999 already settled and outstanding
reservations. Its final attempt queued no inference. This was an explicit local
instance allocation, not another transcript-size failure or a global run ceiling.
The normal operator CAS update changed only `llm.requests` in this test instance
from 1000 to 1000000, the smaller of its existing input/output token budgets.
All other limits, period usage and reservations were checked unchanged. This
keeps finite monthly operator budgets; it is not a claim of unlimited resources.
Evidence: `request-allocation-update.log` and the private operator receipt in
`artifacts/agent-system/pi/long-task/request-allocation-result.json`.

The closed invocation continued through an ordinary new run in the same private
conversation, without replaying prior mutations. A fresh independent source read
confirmed five loaded Statutes scans and no page errors. The fresh agent Browser
also observed `Page 1 / 5` and downloaded the scans. Thus the old empty viewer was
an observation failure, not evidence that the source document was absent. Its
precise session failure is not established by this comparison. The five-page
native reader and final acceptance were still in progress at that point.

## Final managed-context correction and acceptance

Preserving the old summary did not renew it. The bounded transport kept actual
provider input below Pi's context-window threshold even while its retained
projection grew. The runtime now appends a native context-only edit after a
completed tool turn when Pi's own size estimate exceeds the threshold. This
invalidates stale usage for the SDK estimator without changing billed usage,
original receipt parts, authority or uncertain effects. Retained in-flight prompts
are excluded from initial edits.

The new real-SDK regression fails without this hook and passes with it; the
composition suite records 84 passes and five native-only skips. The existing
30-action overhead scenario still compacts three times rather than every action.
A live restored session produced a fresh summary, then completed a narrower
report-only turn. That scope change is not a controlled autonomy benchmark.

The subsequent frozen-source full verification completed with exit code zero:
5191 unit tests passed, with 181 skips, followed by all native journeys including
crash recovery, shared hosting with two Edges and fresh/restarted TLS.
Evidence: `native-compaction-final-verify.log`.
The six native Pages, interactive Statutes reader, independent desktop/mobile
acceptance, suspended workspace, encrypted receipt archive and remaining limits
are documented in the [final local trial report](2026-12-11-pi-six-page-reproduction.md).
