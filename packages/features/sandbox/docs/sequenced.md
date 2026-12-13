# Execute a long task with bounded receipts

Read `workspaces.executions.next-sequence` for the owned workspace, then submit
`workspaces.executions.start-sequenced` with that exact sequence, incarnation,
execution UUID and code. Poll `workspaces.executions.get` for the submitted UUID.

The first sequence explicitly enables sequenced execution on an existing
workspace. Files, saved generations and the current VM are not replaced. After
opt-in, unsequenced execution refuses. Keep the sequence associated with each
submitted operation; never read a newer sequence to retry an unknown request.

The worker retains a bounded recent receipt window and a durable sequence
watermark. An older retired sequence returns `RESULT_EXPIRED` and never runs
again. Unknown receipts remain pinned. A new task cannot turn an uncertain
operation into a safe retry merely by supplying another sequence or UUID.
Inspect affected resources independently when a result cannot be established.
