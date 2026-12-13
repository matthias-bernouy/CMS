# Resume or stop a task

Reloading the UI leaves a durable task running. A replacement coordinator
checks the retained owner, exact installation pin and current permissions.
Use `conversations.inspect` to distinguish a running task from a paused one.

A missing tool reply does not prove a command failed. Read the affected CMS
resource independently, compare the revision and continue safe work. Report
any remaining verification gap. Never blindly replay a submitted mutation.
`runs.acknowledge` can record an owner's review of uncertain effects. It cannot
certify cleanup, supply missing usage or authorize a retry.

An interrupted inference can leave usage pending. A trusted child receipt may
settle it. A confirmed local process stop can charge conservative token usage
and allow a fresh inference. Recovery of a final review retains the completion
proposal. It does not rerun CMS actions. Missing receipts can keep the task
paused and prevent another turn.

Use `runs.cancel` with the conversation ID and run ID to stop a running task
or prevent a paused or failed task awaiting inference settlement from resuming.
Accounting may still settle after cancellation. External effects already
submitted can still complete.

For a failed workspace, inspect its incarnation and revision with
`workspaces.get`. `workspaces.recover` requires those exact values and
`acknowledgeMemoryLoss=true`. It cold-boots the retained disk and discards
JavaScript memory and child processes. Verify affected resources again.
