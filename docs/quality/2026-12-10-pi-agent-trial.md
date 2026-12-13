# Pi agent SDK trial — 2026-12-10

This is an experimental runtime implementation in `codex/instance-agent-lab`,
not a production distribution or a replacement for every existing instance.
The implementation uses the MIT-licensed [Pi SDK](https://github.com/earendil-works/pi),
with `@earendil-works/pi-coding-agent`, `pi-ai` and `pi-schema` pinned to `1.9.0`.

## Execution boundary

The Provider runtime composes `createAgentSession`, an in-memory SDK
`SessionManager`, automatic compaction and exactly two custom tools:
`javascript` and `finish_task`. SDK sessions have no native host filesystem,
shell, credential discovery, extensions, skills or package discovery.
The supplied working directory is the guest's `/workspace`, not a host checkout.
Pi itself runs as trusted Provider code and is not an OS isolation boundary.
Model-supplied JavaScript is executed only in the separate workspace microVM.

Pi manages the conversation, tool loop and context. A gated tool handler yields
its proposal to the existing durable task coordinator. The coordinator persists
the proposal and rechecks authorization before the ordinary workspace execution.
The SDK receives the confirmed receipt only after it has been retained.
No speculative inference may cross that host checkpoint boundary.

CMS discovery and business actions still use the injected Ulvia SDK and Gateway.
Browser and execution still use their installed contracts and existing microVM
backends. Pi introduces no new public contract, capability or actor identity.
The user's current authority is checked by the existing Gateway, not by Pi notes.
An uncertain business mutation stops the host; it is not returned as a routine
correctable Browser observation.

`execution-profile/v3` requires an explicit `piInstances` list and workspace
configuration. Only listed instances use Pi. Existing profile variants do not
activate it. The dedicated local fixture is `http://agent-pi.localhost:18800`;
`agent-visual.localhost:18800` retains its existing engine and conversations.

## Model and persistence

The current model transport is a custom Pi provider backed by `ulvia/llm`.
It converts Pi messages and tool declarations to the existing structured JSON
inference protocol. It uses the Codex development adapter already configured
locally. This trial does not establish native compatibility or performance with
an open-weight model endpoint; no such endpoint was supplied.

Session entries, Provider pin, pending model ID, response receipts, tool proposal
and confirmed result are encrypted in `agent_pi_sessions`. The encryption binding
includes instance, private conversation owner and conversation ID. Updates use CAS.
Each conversation reserves 4 MiB of `agents.eventBytes` before insertion; writes
above that retention budget fail. SDK compaction reduces inference context but
does not erase its complete retained journal or provide unlimited storage.

Pending inference IDs are inspected rather than resubmitted. Compaction responses
have separate bounded receipts because Pi can combine multiple summaries into
one compaction entry. Consumed summaries and assistant responses are retired only
when their SDK records are present. Completion remains independently reviewed.
The shared reviewer no longer requires the previous decision loop's `memory`
format; internal bookkeeping is not a user deliverable.

## Focused evidence

`packages/runtimes/ulvia-provider-server/tests/composition/pi/` contains ten tests,
including the real SDK, with only model responses and host execution scripted:

- optional capture failure followed by another action and reviewed completion;
- checkpoint handoff before execution, no speculative inference or duplicate write;
- uncertain CMS mutation stopping before another inference;
- automatic SDK compaction followed by a fresh action;
- conversation continuity into another user message;
- rejected completion review returned as corrective tool feedback;
- ambiguous inference never resubmitted by a restored coordinator;
- explicit instance activation and rejection of malformed profiles;
- shared review prompt independent of legacy decision-memory requirements;
- real Mongo encryption, owner/instance isolation, CAS, pin and retention refusal.

The Mongo test creates and drops its own isolated database. It does not repair,
reset or delete existing instance state. The focused run passed with 54 assertions.
Logs: `artifacts/agent-lab/validation/pi-focused.log` and `pi-check-final.log`.

## Native observations

The first real-model attempt exposed a summary-consumption integration fault.
Its synthetic draft was preserved; its test workspace was retired. A fresh
conversation reproduced and exercised the corrected compaction path.

The native trial then created a synthetic empty Page, changed its description,
read it back and retained it unpublished at revision 2. Browser navigated to
`https://example.com`, captured a real 1280 × 800 PNG (75,786 bytes), and attached
its pixels through the existing model media path. The Provider then handed the
same task off at a confirmed checkpoint and resumed it after a graceful restart.
An independent HTTP readback confirmed the same Page ID and revision.

The trial also exposed a false review requirement inherited from the old loop.
Correcting that requirement allowed the retained task to finish. Consequently,
its 16 steps / 399,652 input tokens / 9,297 output tokens include diagnosis and
repeated rejected reviews; they are not a clean performance benchmark for Pi.

A second user message completed in three steps / 63,863 input tokens / 2,006
output tokens. It read the same Page at revision 2 and the same workspace file,
and verified the JS counter remained exactly 1 without writing or starting Browser.
No model-quality or efficiency advantage over the previous engine is established.

A third native task attempted to inspect a session outside its current coordinator.
The existing Browser ownership guard refused it before dispatch. Pi continued with
the requested edit of the same synthetic draft, read revision 3 independently,
verified the preserved fields and counter, and explicitly reported no new visual
verification. It completed in five steps / 113,414 input tokens / 6,295 output
tokens. This demonstrates a real bridge refusal, not a simulated Provider outage.
The workspace was then saved and suspended at generation 1; the two existing
`agent-visual` Page IDs were still present.

The headless UI check confirmed the composer, live run state and model/token
statistics without browser page errors. Native evidence, synthetic credentials
and screenshots remain under the private ignored `artifacts/agent-system/pi/`.

## Remaining limits

Graceful checkpoint handoff is demonstrated; arbitrary process death in the
middle of inference, compaction, review or mutation is not a complete Pi recovery
implementation. Ambiguous state remains blocked for reconciliation. No operation
is replayed to hide missing evidence, and no existing conversation is migrated
implicitly. Cancellation and operator recovery require broader native coverage
before this engine becomes a production default.

The structured JSON model bridge, context window and transcript serialization
need profiling with the intended open-weight models. A full website reproduction,
visual fidelity and sustained long-task quality are not established by this
synthetic draft trial. This work does not publish an immutable release, seal a
native upgrade proof or deploy production.

## Repository validation and review

The same worktree's initial `check` and final `check` passed all ten stages.
The ordinary verification suite passed 5,151 tests with no failures, followed by
the ten focused Pi/Mongo/profile/reviewer tests against the final implementation.
Candidate Edge and Provider images built successfully with the pinned Pi packages.

The full `verify` command encountered a Control/monitoring Registry-initialization
failure (`outcome_unknown`, installed Provider/selection mismatch). The exact
candidate-image rerun passed: one test, 157 assertions. This does not erase the
original global failure or establish its root cause. The system upgrade's real
Registry/account/Page rollback/restart journey also passed.

The Pi coordinator adapter and its seven-scenario SDK test file exceed the source
size review threshold (203 and 222 lines). They are retained as cohesive units:
the adapter's proposal/receipt/review/cleanup ordering belongs together, while
the shared test setup already lives in a separate harness. Directory fanout has
no blocking finding. No unrelated dirty worktree findings were repaired.

The full `verify` run completed with exit code 1 solely for that first monitoring
attempt. All other diagnostic stages passed, including Forms/publication recovery,
the 2,623-assertion two-Edge browser journey and fresh/restarted real TLS issuance.
Logs: `artifacts/agent-lab/validation/pi-verify.log` and
`artifacts/agent-lab/validation/pi-monitoring-recheck.log`. The global run is not
reported as clean despite the successful isolated rerun.

The final local UI check showed the last task complete, actual model/token
statistics and the suspended workspace's saved generation 1, with no page errors.
The local test fixture is ready for manual testing; no production readiness claim
is made.
