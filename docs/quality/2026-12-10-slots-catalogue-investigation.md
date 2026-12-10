# Site compositions, catalogue visibility and authoring quotas

Investigation date: 2026-12-10. Starting revision: `36bfa104d`.
Historical investigation before implementation. The later decision makes `hidden`
discovery-only; the `unlisted` proposal below was superseded. Characterization
tests were subsequently updated into regression tests.

Scope at investigation time: local source and executable reproductions; no production writes or runtime
fixes. The cyaxis.fr payloads and logs were not supplied, so the two request IDs
are incident references, not locally correlated traces.

## Findings

| Request | Assessment |
| --- | --- |
| Shared site composition inside a typed navigation slot | Justified extension: current validation rejects the composition before inspecting its output. |
| Site composition containing Shell, navigation and a Page slot | Intended model, with a confirmed publication defect and additional forwarding/cardinality constraints. |
| Change an existing Bloc from `listed` to `hidden` | Legitimate discovery need; the refusal currently protects a real placement restriction. |
| Node/slot/rule diagnostics | Confirmed gap in structural validation and public error projection. |
| Consumers and versions before migration | Partially implemented; improve provenance and connect existing inventories to refusals. |
| Explain the quota of 64 preparations | Recovery already implemented here; scope can be clearer in structured output. |

## Compositions and slots

[slot validation, subsequently split](../../packages/features/content/src/blocs/core/markup/validation/contracts/slots/index.ts)
explicitly excludes `kind: "composition"` from both exact `component` acceptance
and `any-component`. The authored Page gate runs before expansion in
[`assertContentRefsExist.ts`](../../packages/features/content/src/blocs/core/markup/validation/assertContentRefsExist.ts).
Four direct Nav Groups pass; a published site composition producing the same
four groups fails with `content`, `field.invalid`, no diagnostics, and a message
identifying the rejected composition in `nav`.

The renderer already propagates a composition host's `slot` attribute to each
produced root. The reproduction expands only pure compositions, preserving
component hosts, then proves that the resulting four groups satisfy the same
Page contracts. Three/five groups and the wrong Bloc type still fail.

The inverse arrangement has several distinct outcomes:

- An unnamed Page placeholder inside a Shell that exposes only named slots
  fails publication with `fixedContent`: the Shell has no default target. This is
  a valid refusal for that specific structure.
- A correctly named `content` placeholder publishes, but
  [`siteBlocContracts.ts`](../../packages/features/content/src/blocs/core/catalogue/siteBlocContracts.ts)
  omits the snapshot's `slots` and `defaultContent` when constructing its artifact.
  The published snapshot retains the slot; the executable artifact lacks its
  public contract. Inserting a Page child into it then fails. Slot loss is tested;
  default-content omission is established by source inspection.
- Fixed-template validation counts one placeholder as one item. A forwarding
  contract declaring two to three children can fail a compatible receiving
  slot's minimum of two, before concrete Page content exists.

These are local reproductions, not proof of which condition caused request
`8f1a0793-ed9c-4a1e-9398-dc6a51c3cd25`. No fully working generic site-slot
workaround was established. Direct Page children work but duplicate navigation.

Recommended implementation:

1. Publish site slot contracts under their public names (`slot ?? ""`), including
   accepts/min/max and validated defaults. Require explicit republication of
   affected site compositions; do not silently repair stored artifacts.
2. Keep validation of source hosts, attributes, references and composition inputs.
   Resolve pure compositions transparently at slot boundaries, while retaining
   component hosts. Check the effective children's types and total cardinality,
   including adjacent siblings. Expanding every component first would erase
   authored slot boundaries and expose implementation-only native markup.
3. Validate template forwarding using declared type/cardinality ranges, fixed
   siblings and fallback semantics; validate exact counts on concrete Pages.
   A placeholder is not intrinsically one rendered item.
4. Preserve dependency cycle checks, bounded expansion and source provenance.
   Revalidate affected direct/indirect Page consumers and published composition
   contracts under the existing publication fence before changing the artifact.

Acceptance coverage should include nested/empty/multi-root compositions, defaults,
named/default forwarding, wrong types, aggregate min/max, unavailable dependencies,
cycles, expansion budgets, changed shared navigation and unchanged state on refusal.
No additional per-child persistence lookup should be necessary: use the already
loaded catalogue and one bounded resolution traversal.

## Catalogue visibility and stable identities

[`evolution.ts`](../../packages/features/repository/src/collections/core/admission/evolution.ts)
treats `listed → hidden` as a resource-requirement break and returns
`stable_resource`, including across majors. This is deliberate stable-ID policy.
The lower-level structural upgrade comparator alone accepts this change; it is
not sufficient evidence that the full upgrade is safe.

`hidden` is more than discovery metadata:
[`pageDocument.ts`](../../packages/features/content/src/blocs/core/markup/validation/documents/pageDocument.ts)
allows it only under a slot explicitly naming that Bloc. Existing root usage and
`any-component` usage become invalid. Simply removing the evolution guard could
therefore break later Page editing/publication.

For the requested discovery-only change, add a distinct state such as
`catalogue: "unlisted"`: exclude it from general insertion/search results while
preserving all existing document placements and explicit-slot discovery. Keep
the existing `hidden` restriction unchanged. Update parsing, contract enums and
bounds, projection, search, dependency handling, resource impact classification
and reviewed upgrade validation together; a compatible minor release can retain
the Bloc IDs without rewriting Pages. This is a proposal, not an available API.

The currently supported stricter migration uses a new hidden ID, retains and
deprecates the old ID with a replacement, widens receiving slots as needed,
explicitly migrates consumers, then removes the unused old resource in a major
release after preflight. It does not immediately hide the retained old ID.
No automatic same-ID migration for `listed → hidden` was found.

## Diagnostics and migration preflight

Structural slot errors generally provide only `field.invalid`, a coarse field
and an internal message. [`mapError.ts`](../../packages/features/content/src/application/capabilities/mapError.ts)
replaces that message with generic text. Only existing `INVALID_PAGE` diagnostics
are forwarded; `INVALID_SITE_BLOC` currently has a message-only output schema.

Emit bounded structured diagnostics at the rejecting node: stable rule code,
authored path, owner Bloc, target slot, expected/actual type or count, and a
correction suggestion. Preserve composition invocation and definition provenance.
Extend site-Bloc error output and project these diagnostics through both public
errors; never expose arbitrary internal exception messages or authored secrets.

`ulvia/cms.installations` already exposes `list-site-usage` and
`plan-collection-upgrade`. Inventory covers Page paths, direct/transitive uses,
site drafts/published compositions, collection documents and imports. Plans
report missing-resource locations, replacement metadata and source collection
versions; blocked/incomplete plans cannot be applied. Tests demonstrate unchanged
Pages, compositions and installation revision after analysis.

References themselves lack consumer versions/revisions. Add typed consumer
provenance: collection version/digest, Page revision/path/publication state and
site composition definition/draft/published revisions. Link `stable_resource`
to the offending resource/path and to the site inventory workflow. Offer bounded,
paginated reverse usages grouped by resource, distinguishing catalogue and live
consumers. A publication service cannot enumerate every remote installed site;
an empty local inventory cannot waive the stable contract for a breaking change.

## Separate ticket: preparation quota

The budget is 64 unexpired workspaces per authoring root, shared by collections,
contracts, Provider manifests and workflows, including in-progress reservations.
The Provider runtime roots it at the instance's files directory under
`collection-preparations`; it is not per collection or Repository account.
Expiry is seven days; reservation cleans expired workspaces.

`PreparationQuotaError` already names `list-preparations` and
`discard-preparation`. Preparation results include limit/count and both capability
IDs. Listing returns paginated identity, expiry, publication state and quota with
in-progress count. Explicit discard frees a selected preparation without deleting
remote releases/sources. Preserve candidates needed for `sources-pending` recovery.

The remaining improvement is explicit `scope: "instance"` and instance identity
in the quota response, plus equally clear wording in every authoring entry point.
Keep the cap and concurrency protection. Existing signed-HTTP tests verify quota
recovery and refusal of missing authority, foreign instances and invalid queries.
If the deployed message lacks this guidance, compare its runtime version with
this checkout before treating the whole feature as missing.

## Validation evidence

- Starting `bun run check`: 10 checks passed, zero failed.
- Added 13 characterization cases across Content slot tests, collection evolution
  and migration impact. They assert current behavior, including confirmed defects;
  passing tests do not mean those defects are fixed.
- Focused composition/evolution/upgrade/preparation suites: 105 passed, zero failed.
- Signed-HTTP preparation recovery suite: five passed, zero failed.
- `bun run format` applied; only the added test files changed.
- Full `bun run verify`: failed in this sandbox. Its ten static checks passed,
  and the added cases passed in the full test phase. Acceptance encountered
  `EPERM` on listeners/browser processes and denied Docker socket access; image
  construction stopped the command. Some bare acceptance test selectors also
  matched historical worktrees under `artifacts/worktrees`, adding unrelated
  failures. This run does not qualify browser, Docker or TLS journeys. Raw local
  output: `/tmp/ulvia-slots-verify.log`.

Tests are under `packages/features/content/tests/blocs/composition/slots/`,
`packages/features/repository/tests/collections/admission/evolution/catalogue.test.ts`
and `packages/features/repository/tests/collections/installations/upgrades/impact.test.ts`.
No production behavior changed, so no new runtime performance measurements or
authorization implementation tests were required.
