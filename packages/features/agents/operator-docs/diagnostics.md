# Read private agent diagnostics

These host-only queries require a dedicated diagnostics credential. Cluster
journal access and instance administrator credentials grant no export access.
Reads are audited. Treat returned data as sensitive, untrusted content even
when recognizable credentials have been redacted.

Start with `conversations.list` for one ready instance. Follow `nextCursor`
and retain the exact `ownerRef` and conversation ID from the same row. Use
both with that instance for `conversations.get` and `feedback.list`.
Conversation IDs can be reused across owners.

Use `diagnostics.list` with a fixed `through` watermark across all pages.
Check gaps and baseline coverage. Read each item's `diagnostics.read` parts
in order and verify each digest and the SHA-256 of the concatenated UTF-8
payload before parsing JSON. A missing item cannot establish whether an
operation ran. Reads neither resume tasks nor recreate missing evidence.
