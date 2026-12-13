# Sandbox foundations

The root export contains generic isolated-backend ports only. It does not start
workers, select a production backend, grant authority or provide a CMS contract.
Profiles include guest resources and the host memory ceiling; runtime allocation
must account for hypervisor and snapshot overhead as well as guest memory.

The server-only `@bernouy/sandbox/snapshots` subpath seals and opens regular files
through an injected KEK provider. AES-256-GCM binds an opaque owner scope,
environment, snapshot, generation, image digest and file kind. Callers must
supply the expected binding independently of the untrusted manifest. Feature
services authenticate callers and check ownership before reading any file or
metadata. These helpers do not infer owner identity from a filename or resource ID.

Files stream through bounded buffers with cancellation and byte accounting.
Decryptions write private quarantine files; only successful tag, size and digest
verification publishes the destination. Existing destinations are never replaced.
Source symlinks/nonregular files refuse; output uses exclusive private temporary
files, atomic linking and directory fsync. Filesystem adapters require POSIX
semantics and a trusted private parent directory.

Keys and plaintext are never returned in manifests or logged. Wrapped keys are
opaque and retain their exact key ID; missing keys are errors, never a request to
repair a snapshot or create a replacement key. Rotation/retention is owned by the
injected key service. The storage helpers use fresh per-file data keys and IVs.

A production snapshot coordinator must quiesce the VM, commit all authenticated
files and metadata, stop its incarnation and only then release active compute.
It owns exclusive leases, generation fencing, compatibility, quotas, retention,
crash recovery and removal of plaintext staging. Use appropriately bounded private
volatile scratch storage for plaintext; the cipher helpers alone do not turn an
arbitrary persistent source directory into encrypted storage. Keep decrypted
memory backing available for the lifetime of a restored VM mapping.

Tests exercise binary integrity, owner/image/generation confusion, corrupted tags,
wrong keys, size growth, asynchronous input mutation, cancellation, private modes,
immutable destinations and descriptor/temporary-file cleanup.
