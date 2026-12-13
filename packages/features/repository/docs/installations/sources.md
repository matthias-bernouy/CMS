# Source installations and selections

Use `sources.installations.list` with an explicit limit of at most 100. Continue
with the returned cursor and the same Source filter. Cursors belong to one CMS,
site and query. `sources.installations.get` requires both a Source ID and an
installation ID; the installation ID alone is not an authorization coordinate.
Responses omit configurations, credential references and complete runtime reports.
A reported status is an observation, not an execution grant.

`sources.selections.get` returns exact Source pins, installation IDs and capability
denials. To replace them, send the complete reviewed set and its expected revision
to `sources.selections.replace`. Missing approvals, unavailable metadata, ambiguous
ancestry or unsatisfied dependencies refuse the replacement. A revision conflict
requires reading and reviewing the current state again.

These operations require the current CMS administrator's accepted invocation.
A Source's machine identity or delegated browser call cannot administer installations.
Core Sources and their management permissions cannot be removed, redirected or
blocked through these commands; use the explicit reviewed system workflow.

`sources.installations.set-status` uses the installation's current revision.
Revocation is terminal. Changing status does not rewrite a selection review:
after enabling an installation, review and replace selections before expecting
execution to resume. Verify the resulting installation and selection revisions.
