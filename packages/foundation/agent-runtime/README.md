# Agent task runtime

Generic orchestration through injected model, review, execution, authorization,
progress and checkpoint ports. This package has no CMS, environment, filesystem,
network, provider credentials or sandbox adapter dependencies.

`newTaskCheckpoint()` starts a task; `runTask(checkpoint, limits, ports, signal)`
advances it. Model proposals either execute code with a progress message or
propose a terminal `completed`, `blocked` or `needs_input` result. Every proposed
terminal result goes through the host's independent review port. A rejected
result becomes feedback for another decision within the original cumulative
budget. Review is a quality check, never an authorization boundary or proof
that arbitrary model statements are correct.

Hosts must implement durable compare-and-swap checkpoints AND exclusive task
leases. `save` receives the expected prior revision; failed checkpoint writes
stop work without retry or dispatch. Authorize before model/execution and again
after model/review waits. The executor must separately reauthorize individual
business calls, enforce task scope and retain authoritative command receipts.
No code proposal, checkpoint identifier or model verdict conveys authority.
Execution IDs are local to a checkpoint; ports must bind them to the task identity
and its fenced lease before using them as job or command keys.

The runtime commits intent before inference, review and code dispatch. Interrupted
code remains uncertain and cannot automatically replay. Lost inference/review
usage fences resumption until explicit reconciliation. `recoverTaskCheckpoint`
validates persisted data and exposes these states; it never clears pending work,
fabricates usage or repairs missing mandatory fields.

Step and reported-token budgets accumulate across resumes. The host/model service
owns pre-dispatch quota reservations and upstream request limits; post-response
metering alone cannot guarantee an upstream billing ceiling. Context/code/output
bounds use declared character limits; checkpoint serialization also has a hard
UTF-8 byte limit. Context compaction must be explicit and preserve durable action
evidence outside the model window. Progress and output ports must enforce their
own retention, byte, private-access and cancellation policies.

The package provides no worker scheduler, lease store, encrypted persistence,
CMS contract, production isolation backend or model transport. Those belong to
injected feature/runtime services. Tests cover premature acknowledgements,
revocation, lost responses, CAS refusal, budgets and recovery without replay.
