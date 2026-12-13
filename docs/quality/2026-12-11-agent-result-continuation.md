# Agent continuation after missing tool results

Date: 2026-12-11. Candidate branch: `codex/agent-evidence`.

The Agent integration previously classified errors using contract/version-specific
exceptions, set a run-wide uncertainty flag and refused all subsequent SDK calls.
The flag also invalidated the enclosing workspace execution. This prevented the
Agent from reading the resources needed to establish what had happened. These
policies belonged to the host integration around Pi, not Pi itself.

The candidate removes that global fence and the hardcoded error whitelist.
Declared errors retain their actual code and output as tool feedback. Missing
results remain explicit observations, with instructions to inspect current
resources or receipts, continue independent authorized work and state unresolved
verification limits. They never become claims of successful writes.

An exact terminal owned workspace receipt can settle the old JavaScript proposal
as an observation even when its business outcome remains unconfirmed. Recovery
clears that proposal without resubmitting its source. A queued or running child
remains pending and is polled on recovery. Revocation, cancellation, invalid
receipts, unavailable workspaces and unresolved inference accounting retain their
existing checks. No change is made to Gateway or SystemJobs outcome protocols.

A previous uncertain run no longer requires `runs.acknowledge` to admit a new
owner-authorized task. The historical state and receipts remain unchanged. The
legacy acknowledgement API remains available for admitted contract compatibility;
the Studio no longer requires or displays its confirmation button. No human
inspection is inferred when a new Pi invocation retires an old proposal.

Command protection is scoped to the exact admitted contract/version, capability,
canonical input and binary content identity. A lost keyed command retains its
original key; a natural command retains its declared retry semantics; an identical
non-idempotent command is refused without blocking reads or independent work.
At most 128 unresolved command fingerprints are retained per coordinator; inputs,
binary data and keys are omitted from model activity. Confirmed commands release
entries. Rejecting a later submission cannot erase an earlier missing result.
This is an interim local protection, not a durable exactly-once protocol or
semantic equivalence proof across changed inputs and host replacements.

The shared Gateway remains the authorization boundary. Each SDK call retains its
fresh authority, installation pin, owner binding and delegated identity checks.
The local command guard adds one bounded canonical-input hash per command and no
Gateway round trip. Generic Provider workspace bridges are unchanged.

The remaining Agent SDK bridge still combines transport, Browser ownership,
media handling, diagnostics and some Content-specific capture hooks. A future
refactor should separate these responsibilities and move domain behavior into
its owning contract/provider. This change does not claim that broader refactor.

Validation evidence is retained under `artifacts/agent-evidence/uncertainty-*`.
The original `agent-fresh` instance is not changed, restarted or probed.

## Validation

- Starting and post-change `check`: 10 phases passed, no failed phase.
- Focused Agent suites: 95 passed, four optional Mongo cases skipped. Three of
  those Mongo cases were then run against the candidate's dedicated Mongo:
  three passed, 59 assertions, including encrypted Pi ownership and new-run admission.
- Full verification's general test phase: 5,205 passed, 183 optional skips,
  no failures. The full command also exercises native infrastructure journeys;
  its remaining failures are recorded separately below.
- Real Pi run `18e9e2b2-551d-4597-b2f6-6aaf3c01abaa` completed in three
  steps on `agent-evidence.localhost:19000`. A deliberately stale Page revision
  produced `REVISION_CONFLICT`; the Agent read current state, corrected only the
  description and independently read back the result in that same run.
  Two write attempts produced one refusal and exactly one committed write:
  revision 4 became 5; ID, path, title, content and visibility were unchanged.
  No Page was created or published.
- Chromium desktop/mobile smoke: no mandatory acknowledgement button, sending
  enabled on a settled conversation, no JavaScript error or horizontal overflow.
- The 279 prior diagnostic records remain intact. The new run added 115 records
  through sequence 394, with no gaps. Its actual refusal, execution results and
  checkpoints are retained; refusal content and part digests were verified.
  Operator reads still return 401 without a token and 404 for a foreign owner.

The full `verify` run encountered a Control fixture failure while initializing
its Registry (`Installed Provider contracts do not cover the current selections`)
and a historical Forms upgrade fixture failure while applying the old 1.0.25
CLI, before candidate activation. Neither is represented as a passing global
verification. The exact logs are `uncertainty-verify.log` and the isolated Control
retry log in the candidate's evidence directory. The system upgrade crash/restart
journey and the real account/permission journey passed in that same campaign.

The full command finished with those two failed diagnostic stages; all remaining
stages, including Edge restart/two-site browsing and both real TLS journeys,
passed. Control was then retried alone with the exact same candidate images
(`0.1.0-verify-7f6f995d-ad76-4301-9ceb-6ae71200a0d4`): one test passed,
164 assertions, 149 seconds. The aggregate command is still recorded as failed;
the historical Forms setup failure has not been represented as resolved.

The corrected native candidate remains available at
`http://agent-evidence.localhost:19000/.cms/agents`. Its code fingerprint is
`sha256:a9a8cab66c3a9338e45ae1019aa8dd7e63078c8cbb31621f0f2dfae3ff8a3a50`.
The large pre-existing SDK bridge and engine composition files remain cohesive
for this scoped change; the broader responsibility split described above remains
pending rather than being hidden behind mechanical file splitting.
