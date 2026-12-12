# Author Sources

Use `prepare-source` to validate a complete Source snapshot, then `publish-source`
with its exact `preparationId` and `expectedDigest`. A Source describes capabilities,
connection policy and outbound requirements. It contains neither runtime code nor
live credentials. Publication, installation and deployment are separate actions.

Follow the [Source snapshot guide](sources/source.md) for identity, capabilities,
documentation, fixture bytes and exact parent pins. Preparation writes only a
private, instance-scoped temporary workspace. It does not import dependencies,
install resources, publish releases or deploy a runtime.

Parent resolution checks exact Source coordinates and digests. Requirement
witnesses come from the connected Repository's current Source catalogue, or the
host's admitted Sources when disconnected. Ancestors are verified without fetching
their documentation or fixture assets. One preparation allows at most 64 Source
releases including ancestors, 64 catalogue queries, 128 metadata requests, four
network reads in flight and 8 MiB of response metadata. Each version listing must
fit one page of at most 64 releases. Unavailable dependency transport returns
`CORE_UNAVAILABLE` rather than an invalid-source diagnosis.

Inspect `valid` and every diagnostic. A refused candidate has no publishable
preparation. A successful result identifies its preparation, release digest,
source digest, namespace, Source ID and version. The receiving Repository still
checks current namespace ownership, references, publication history and immutable
bytes at commit. Preparation alone grants no permission to publish.

Configure the Repository account connection and inspect its current namespaces
before publishing. A preparation from another instance, kind or Repository, an
expired preparation, changed authored text or changed fixture bytes is refused.
Published bytes cannot be overwritten; edits require a permitted new version.

Publication retains private editable sources after publishing the immutable
release. `publicationState: sources-pending` means only retention needs completion;
`unknown` means the commit response was lost. Restore access and retry
`publish-source` with the same preparation and digest. Keep that preparation;
do not change the version to retry. A verified receipt permits source completion
after restart without recompilation or another upload. Namespace ownership is
checked again before recovery.

Use `get-source-snapshot` with `kind: source`, namespace, full Source ID and version
to retrieve editable files. The connected account must still own that namespace.
A null result means no retained snapshot was returned, even if a public release
exists. Preserve exact immutable fixture references when authoring another version.
Packaged fixtures become public release assets, including bytes originating from
a private managed file generation.

All resource kinds in one instance share 64 unexpired preparations and a seven-day
expiry. `list-preparations` exposes their IDs, resources, expiry and publication
state. `discard-preparation` removes one explicitly chosen workspace, leaving
published releases and retained sources intact. Preparations are temporary;
published retained snapshots are the durable editable source.

Read the published release and retained snapshot back and compare the exact
digest. Report whether the Source is prepared, published, installed or deployed.
These actions never implicitly change site selections or execution grants.
