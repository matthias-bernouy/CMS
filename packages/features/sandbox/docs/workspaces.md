# Durable workspaces

Use `workspaces.*` for owner-private work that must outlive a conversational run.
The older `environments.*` API remains the ephemeral JavaScript environment API;
it does not acquire persistence by being called on a newer contract release.
Workspace execution requires an operator-configured worker pool and allocation.
An unavailable backend refuses; it never falls back to executing code on the host.

Create lazily when execution is actually needed. Reuse an existing workspace ID
only within the current verified source installation. Inspect its state before
work. `get` and `list` do not allocate compute or renew the idle deadline.
`resume` is explicit and returns a fresh incarnation; use that incarnation for
subsequent executions. A stale incarnation is refused before code dispatch.

`workspaces.executions.start` accepts a caller-generated UUID and returns a job.
Poll `workspaces.executions.get` until terminal. Print focused output and respect
limits; submission is not completion. An uncertain result requires observation
and reconciliation, never resubmission as a new execution. Earlier completed
execution IDs cannot be used to dispatch the same code again after output expires.

Files and deliberate JavaScript globals survive a successful complete suspension
and restoration. They are private working state, not published CMS resources.
Ending a run revokes its capability channel but retains the workspace. A new task
must obtain current authorization; snapshots do not retain previous task grants.
Browser sessions, sockets and external business mutations are not rolled back.

Idle workspaces suspend after the configured deadline, at most 15 minutes. Active
executions and transfers have independent limits. Sleeping retains disk and
snapshot quota. Count, active-compute, storage and retention limits can refuse
admission while leaving existing files intact. Inspect the visible expiry before
relying on a workspace as long-term storage; export important artifacts explicitly.

For deletion, read the current revision and incarnation, then call
`workspaces.delete`. This is separate from cancelling or completing a run.
Unknown termination remains charged until reconciled. A failed or incompatible
snapshot is never replaced with an empty disk, and an older snapshot is not
silently restored over potentially newer interrupted work.

Generic Providers execute with their own current machine authority and manifest
requirements. No human delegation is inferred. Agent-owned workspaces additionally
require the matching live conversation execution bridge. The local `ulvia` CLI
and global SDK have the same current rights; saved processes cannot reuse an old
execution channel.

For `workspaces.recover`, inspect failed state, current incarnation and revision,
then explicitly acknowledge loss of unsaved memory. Recovery cold-boots the latest
available disk and never repeats prior executions. Corruption, missing keys or an
unreachable assigned worker may require operator recovery; do not loop or create a
replacement under a new ID to bypass an uncertain action.
