# Conversation workspaces

This Agent release uses a private, persistent workspace when the instance has an
explicit worker allocation. A greeting allocates no machine. The first JavaScript
execution creates it; subsequent runs in the same conversation reuse it.

Use workspaces.get to inspect availability and state without waking a machine.
workspaces.suspend saves files and JavaScript state before stopping compute. Idle
workers also suspend automatically. A later execution resumes the exact admitted
generation. Model context and current task permissions are supplied anew: saved
code never retains authorization to call the CMS.

The cluster allocation bounds retained and active workspaces across all workers
and Provider sources in this instance. Instance administration cannot raise that
ceiling. A stopped workspace still consumes storage. workspaces.delete permanently
removes its files and snapshots after checking incarnation and revision; inspect
the current workspace first. Deletion does not delete the conversation or undo
CMS changes. A deleted workspace is not silently recreated under the old identity.

An unreachable worker or interrupted execution requires inspection. No worker
failover, old-generation rollback, automatic command replay or empty replacement
is permitted. An incompatible image cannot resume a saved memory snapshot.
