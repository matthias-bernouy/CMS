# Pi compaction interrupted by the development inference deadline

Date: 2026-12-11. Workspace: `codex/agent-evidence`.
Instance: `agent-evidence.localhost:19000`.
Conversation: `2cf526e3-06ff-4f86-b7d0-c231a40dadc3`.
Run: `0633f2cb-68a8-4fb3-9804-a2a040b55945`.

## Initial investigation (before activation)

Four retained consecutive inference jobs ended after 90.422, 90.211, 90.368 and
90.318 seconds. All used `development-astra` / `gpt-6-astra`, the same 548-character
response schema and no image attachments. The first prompt contained 60,881
characters; the next three were identical 63,870-character prompts with SHA-256
`d46b01113cfff304beca1d7a848e5933c905592f1977006a25d382b9fd260f24`.
These were automatic Pi **compaction summaries**, not business tool requests.

The development adapter unconditionally stops its Codex child after 90 seconds.
Each stopped child returned exit code zero with startup events but no final
agent message or completed turn. The parser classified that absence as
`invalid_result`, obscuring the adapter's own timeout.

An isolated copy of the adapter replayed the exact last prompt and schema with
the same model and options, allowing up to 300 seconds. It returned successfully
after **101.827 seconds**: a valid `{text, tool: null}` result containing an
18,425-character summary. Reported usage was 22,460 input and 4,926 output tokens.
No returned action was executed and no CMS tool was available in the probe.
The original conversation was not modified or resumed by this investigation.

A short control request using the same model, schema and adapter options returned
successfully in **4.273 seconds**. This rules out a generally unusable schema or
completely unavailable model service in these experiments. It does not measure
the separate contributions of queueing, prefill and generation to latency.

The official CLI documentation describes the JSONL event stream and final turn
usage expected by this adapter:
[Non-interactive mode](https://developers.openai.com/codex/noninteractive).

## Recovery and presentation

The host retired three stopped inference receipts, with trusted child-stop
confirmation, and retried compaction without a new CMS tool result. It did not
replay earlier CMS mutations. After the fourth failed call, the retained
three-recovery guard stopped automatic continuation. At the investigation snapshot, the run was failed.
The UI's assistant transcript contains terminal failure messages from earlier
attempts even though recovery subsequently reopened the same run.

Interrupted inference usage was not measured. The existing recovery charges
512,000 input and 32,768 output tokens per retired inference conservatively.
Those counters must not be interpreted as measured usage of the missing response.

## Additional limits found

Raising only the child timeout is insufficient as a general fix: LLM SystemJobs
have a 120-second deadline, and the Agent model polling loop also uses 120 seconds.
Those bounds need a consistent request policy, cancellation and diagnostic reason.
A longer task must not be confused with a stalled individual request.

The diagnostic archive reached **33,554,430 of 33,554,432 logical bytes** and
recorded **902 failed captures** at the snapshot. Its quota did not stop the run;
it prevented full additional diagnostic retention. The authoritative conversation,
Pi journal and retained inference jobs remained readable. Archive retention and
incremental checkpoint capture need separate treatment rather than claiming that
all diagnostic details survived.

## Evidence and scope

Private prompts, snapshots and probe output remain under
`artifacts/agent-evidence/inference-investigation/`, mode 0600. Safe timing and
metadata are in `snapshot-report.json`, `probe.log` and `control.log`.
No production executable source was changed, no instance was restarted, and no
user action or model response was replayed against the CMS. `agent-fresh` was not
accessed or changed. This report establishes the failure and required correction;
it is not a claim that the fix has already been deployed.


## Candidate correction and retained-run acceptance

Activated on 2026-12-11 at 19:06 UTC, only on `agent-evidence.localhost:19000`.
The same retained run resumed at step 51. The retired response dispatched no CMS
action; its conservative accounting is still explicitly distinguished from
measured usage. Its newly submitted Pi compaction completed between
19:06:27.194 and 19:08:11.839 UTC (**104.645 seconds**), exceeding the old 90-second
cutoff. The agent then resumed SDK calls and workspace execution. A second compaction
job also succeeded in **110.309 seconds**, followed by further model decisions.
The retained run reached step 71 and obtained a real `pages.capture` receipt,
then attached its PNG to a model request for visual inspection.

The runtime profile now selects a 600-second per-inference SystemJobs deadline.
The local child and HTTP backend consume that authoritative abort signal; the
polling loop uses the retained job deadline with ten seconds for termination and
receipt persistence. Local child termination is awaited before a trusted stopped
receipt is emitted. Timeout and interruption have distinct metadata-only reasons.
A host budget increase permits recovery of a previously exhausted short-deadline
request, without relaxing the repeated-failure guard for new requests under the
same policy. Cancellation and current authority checks remain in force.

Inference reconciliation now pauses with an activity event rather than appending
a false terminal assistant reply. Compaction start/completion are visible public
activity, and a resumed run identifies earlier interruptions as historical.
Chromium verified this state on desktop and mobile, without page errors or mobile
overflow (`ui.log`, private screenshots under `artifacts/agent-system/ui/`).

The archive admission ceiling is host-configurable and now 128 MiB on the candidate.
The existing reservation already covered that allocation. New checkpoint evidence
references immutable encrypted message/event/observation fragments, with
instance/owner/conversation-bound persistent lookup and bounded in-memory caches.
Full exports include the fragments. Authoritative execution checkpoints are not
changed by this diagnostic representation. Native Mongo tests reconstructed an
80,000-character message and exact observations, reopened references without new
captures, captured exactly one new fragment for one appended observation, and
rejected an owner-substituted reference.

Live capture passed the old ceiling: 34,955,821 serialized bytes at sequence 2,578,
with the **same 902 historical failures**. Earlier missing evidence remains missing;
capacity increases do not erase or reconstruct those gaps.

Before activation, `check-final.log` recorded all ten static checks passing.
`focused.log` recorded 74 passing behavior tests and one optional native skip;
`mongo.log` recorded three passing native Mongo tests / 70 assertions. These cover
child termination and cancellation, deadline ownership, profile validation, paused
recovery without duplicate tool dispatch, archive isolation and reconstruction.
The general `verify` test stage passed **5,210 tests**, with 184 optional skips
and zero failures. Full native verification subsequently completed with exit code zero; the exact
log is `artifacts/agent-evidence/inference-investigation/verify.log`.

The original `agent-fresh` runtime and data were not accessed or changed.
No official Repository namespace was claimed and no production release was
published by this correction. The candidate retains its configured local Registry.

At the 19:42 UTC acceptance snapshot the same run was still active at step 138,
with `usageUncertain=false`. Five retained successful inference jobs exceeded
90 seconds, including three exceeding 120 seconds. These are retained
non-compacted receipts, not the total number of model requests. No new archive
failures had appeared: 101,937,224 bytes, sequence 6,132, still 902 historical
failures. The archive remains bounded at 128 MiB; capture capacity is separate
from task continuation.

The coordinator remains a cohesive 216-line lifecycle function: admission,
checkpointed execution, physical cleanup and final lease release share its
state. Its existing size warning is retained rather than splitting those
transitions mechanically. The new checkpoint-fragment adapter and native test
remain below the repository's review threshold.

## Final verification

`bun run verify` completed with **exit code 0** on this candidate checkout.
All ten static checks, the 5,210-test general suite, native capture and Mongo
journeys, monitoring, historical/system upgrade crash recovery, accounts, Forms,
publication/availability, the 2,581-assertion two-Edge browser journey and fresh/
restart TLS journeys passed. The previous task's intermittent Control/Forms
fixture failures did not recur in this serialized run. This is local candidate
acceptance, not a production release or a claim that the user's homepage is
finished or visually identical. The retained Agent task remains active.

Final native diagnostics tests passed three cases / 70 assertions, including
cross-instance isolation and recovery after a rejected fragment lookup.
`git diff --check` passed. No unrelated dirty source was reset or staged.
