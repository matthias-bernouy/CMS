# Repository and Gateway flows

Repository prepares and stores artifacts and site choices; Gateway invokes the
selected capabilities. Runtimes inject storage, transport, credentials and trusted
actors. This overview links the detailed contracts rather than restating them.

## Artifacts and site state

| Object | Owner and role |
| --- | --- |
| Contract release | Platform language/admission; feature-owned publication catalogue. |
| Provider manifest | Immutable exact implementation claims and requirements. |
| Installation | Site-approved endpoint/account, manifest pin, configuration, secret references and administrative state. |
| Runtime observation | Fresh report of exact available releases; never an approval or grant. |
| Selection | Site-owned exact contract/installation graph and restrictions. |
| Collection release | Immutable Blocs, examples, themes, texts and assets; separate from live Pages. |

Preparation, approval, selection, observation and invocation are distinct steps.
An admitted artifact is not necessarily published, installed or executable. Use
[Provider connections](connections.md) for lifecycle sequencing and
[release upgrades](../architecture/release-upgrades.md) for reviewed graph changes.

## Invocation

```text
HTTP request -> Access actor resolution -> exact selected installation/release
             -> Gateway authorization -> admitted Provider binding
             -> validated outcome -> Edge response policy
```

Shared Edges select a tenant through hostname routing and scoped control leases.
They receive no Provider operator secret and no caller-selected tenant identity.
Content owns rendering and static Page requirements; a Page or referrer grants
no live invocation authority. See [shared hosting](../architecture/shared-hosting.md),
[Content delivery](../architecture/content-delivery.md) and
[authentication](../surfaces/access-authentication.md).

Provider-to-CMS calls use approved manifest requirements and fresh selected
routes, not an editable parallel grant list. User aliases are Provider-wide;
revoking an installation does not delete that identity. Source quotas and delegated
actor constraints are specified in [connections](connections.md) and
[delegation](delegation.md). [Gateway](../../packages/platform/gateway/README.md)
defines binding transport, streams, effects and unknown command outcomes.

## Reference by task

- Publish, discover or transfer artifacts: [Community Repository](../architecture/community-repository.md).
- Understand coordinates/channels: [Resource identities](../architecture/repository-resources.md).
- Build authored resources locally: [CLI](../../packages/runtimes/ulvia-cli/README.md)
  and [SDK releases](../development/sdk-releases.md).
- Admit or install collection resources: [Collection API](../../packages/features/repository/src/collections/README.md).
- Review exact pins/grants and recover interrupted switches: [Release upgrades](../architecture/release-upgrades.md).
- Connect an agent: [SDK onboarding](../agents/README.md).
- Upload/download bytes or inspect representations: [Files and images](../images/README.md).
- Find feature APIs/adapters: [Repository exports](../../packages/features/repository/package.json).

## Current limits

No administration Page collection is bundled. Cookie-authenticated commands still
need a centralized Origin/Fetch Metadata policy; cookie flags and capability access
alone do not supply one. Mongo contract publication has no fixture-byte store.
Registry's reference storage is single-replica; Files derivative scheduling is
process-local. See the owning guides for bounds and recovery limits.
