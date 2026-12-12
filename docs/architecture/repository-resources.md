# Repository Resource Identities And Release Channels

Sources, collections and Workflows use complete `namespace/name` identities.
`sourceId`, `collectionId`, `workflowId` and a Repository resource reference's
`id` contain that complete identity. `publisherId` must equal its namespace.
Transferring a namespace changes its account owner, not stored release identities.

`ulvia/cms.content` and `other/cms.content` are independent Sources. Exact versions,
digests and yanks retain the namespace. Source hostname ownership includes both
namespace and local name; canonical external domains are also supported.
Authored folders and filesystem storage use the local name below the publisher
folder. The CLI accepts `example/ui@1.0.0`, with the namespace once.

## Official names

| Resource | Identity |
| --- | --- |
| CMS Sources | `ulvia/cms.content`, `ulvia/cms.access`, `ulvia/cms.files`, etc. |
| Technical Sources | `ulvia/provider.connections`, `ulvia/provider.cms-instances` |
| Repository Source | `ulvia/repository` |

Resource kind belongs to the coordinate. A Source and collection may share an
identity. Registry catalogue, search, publication, transfers and snapshots refuse
retired `contract` and `provider-manifest` kinds. No official collection is bundled.
Source-aware search filters use `sourceId`; rows return `sourceIds`, including
verified ancestors. Immutable collection and Workflow v1 requirements still use
their serialized `contractId` field; this does not create a public Contract release.

Collection names remain nonreserved kebab-case. HTML/CSS identifiers use
`resourceRuntimeNamespace(collectionId)` and a `--` member separator:
`example--ui--card`, `example--ui--accent` and `example--ui--selection`.
The shared helper escapes publisher punctuation so different namespaces cannot
produce the same prefix. Text and asset expressions keep canonical ownership,
for example `{{ cms.i18n.example/ui.submit }}` and
`{{ cms.asset.example/ui.icons/check.svg }}`. Local translation and text IDs
remain local IDs.

Native calls use `/.cms/call/ulvia/cms.content/<binding-path>`; logical calls use
`/.cms/query/ulvia/cms.content/pages.list` or the corresponding mutation route.
Resource identities used as one binding parameter are URI-component encoded,
for example `ulvia%2Fcms.content`. The current Gateway still uses private API selection models. SDK calls identify
an API and capability;
clients discover their current schemas through the native capability catalogue.

## Stable And Beta

The channel derives from canonical SemVer. `1.0.0` is stable;
`1.1.0-beta.1` is beta. The beta filter also includes `alpha`, `rc` and any other
SemVer prerelease. There is no mutable `beta` flag, namespace suffix, separate
collection identity or floating release pointer.

- Repository search defaults to `channel: "stable"`; `"beta"` and `"all"` are
  explicit alternatives. The latest stable and latest prerelease are retained
  independently, so a newer beta cannot hide stable discovery.
- Historical catalogue listing defaults to all releases and accepts the same
  channel filters. Filters participate in pagination cursor identity.
- Available collection installation discovery defaults to stable. Its channel
  input permits prereleases explicitly and returns release-channel metadata.
- Exact downloads, installed releases, Provider approvals and contract selections
  retain their exact versions and digests. A new beta never upgrades a site.

Promotion publishes a new stable SemVer release through ordinary admission;
`1.1.0-beta.2` remains immutable when `1.1.0` is published. Stable maintenance is
not blocked by a newer prerelease. Preview versions must increase within their
release target; a prerelease cannot be added behind that target's stable release.
Existing stable-line compatibility and resource-identity guarantees still apply.
New preview-only capabilities or collection members may evolve before they are
stabilized, but preview status cannot weaken an already stable identity.
Source description compatibility does not prove that a running build implements
the selected exact digest. Runtime support and reviewed authority remain separate.

## Baseline and remaining work

Official Source descriptions are generated from the SDK inventory;
`infra/releases/ulvia.release.ts` is the trusted local build entry. Bootstrap
contains system artifacts only. Collections remain ordinary authored, published
and installed Repository resources. Current Source versions preserve existing
requirement ranges; there is no implicit version reset.

Source-only public APIs do not complete native instance storage or installation
migration. Current Gateway execution retains private transitional models. Follow
[the implementation gates](../development/source-refactor.md) for the distinction
between implemented boundaries, pending migration and native deployment evidence.
Historical unqualified IDs and previous platform formats have no implicit aliases.
