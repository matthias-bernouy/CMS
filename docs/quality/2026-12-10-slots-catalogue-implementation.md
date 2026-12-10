# Site compositions and catalogue visibility: implementation evidence

Date: 2026-12-10. Scope: the main CmsCore working tree, after the
[initial investigation](2026-12-10-slots-catalogue-investigation.md).
This records source changes and local checks; it is not a production release proof.

## Resulting behavior

- `catalogue: hidden` controls discovery only. Hidden components remain valid at
  Page roots, in explicitly typed slots, and in `any-component` slots. General
  suggestions omit them; `pages.slot-catalogue` includes them when explicitly
  accepted by the selected parent slot. Generic slot suggestions remain listed-only.
- Catalogue visibility is excluded from a resource's compatibility contract.
  A visibility-only change preserves IDs and supports a patch release. Stable
  resource protection still rejects incompatible contracts under an existing ID;
  export retirement and removal keep their existing rules.
- Authored wildcard exports include hidden resources. Explicit exports remain
  authoritative. Recompiling a formerly filtered wildcard can add exports, which
  is a separate release evolution change; hiding alone does not require that addition.
- Published site compositions preserve public slot names, accepts, cardinalities,
  and insertion defaults. A named public placeholder must target the receiving
  component's corresponding named slot.
- Typed slots validate the components actually emitted by transparent compositions.
  All emitted items and adjacent siblings contribute to cardinality. Retained
  component boundaries continue to own their own slot validation.
- Republishing a composition checks affected published compositions and Pages
  transitively before mutation. An invalid replacement leaves business state intact.
- `INVALID_PAGE` and `INVALID_SITE_BLOC` can return bounded diagnostics with a
  stable rule code, authored node path, receiving Bloc and related resource IDs.
  Technical faults retain their generic public response.
- `list-site-usage` supports collection/resource/consumer filters and returns
  Page revision/state, site Bloc draft/published revisions, or collection version
  and digest. Cursors pin the inventory and filters. Upgrade issues may carry the
  same provenance; publication refusals identify the stable resource to inspect.
- Preparation quota responses identify an instance-wide limit of 64 shared
  workspaces, including in-flight reservations, the seven-day lifetime, and the
  existing list/discard capabilities used to recover capacity. The cap is unchanged.

## Validation and compatibility decisions

Concrete Page instances must satisfy every effective type and cardinality rule.
Abstract public forwarding slots may be broader than a receiving private slot
when they have a viable intersection: concrete uses are checked after projection.
Requiring every theoretical public input to fit would reject existing admitted
composition templates. The immutable Mossa 1.18.0 fixture remains unchanged and
passes admission with its original digest.

Authored Page inputs are validated before projection. Generated composition
assembly keeps the existing fixed-markup native ownership policy; managed native
constraints on authored inputs remain enforced. Expansion is request-local and
bounded by depth, work and character budgets, including across Page roots.

Upgrade preflight validates local templates/defaults in their owning Bloc context.
A `<slot>` template is not a standalone Page. Insertion examples retain Page grammar.

Content, Authoring and Installations contracts are now `2.1.0`; the official
Provider manifest is `2.2.0`. Previous Content `2.0.0`, Authoring `2.0.0` and
Installations `2.0.1` contracts are retained byte-for-byte, in addition to earlier
retained releases. Compilation verifies 12 retained implementations. The existing
`pages.editor-catalogue` binding remains unchanged; contextual discovery uses the
new `pages.slot-catalogue` capability.

Previously published site artifacts that lost their slot contract need explicit
republication after installing this implementation. There is no implicit repair
of persisted artifacts, no identifier migration, and no deployment in this task.

## Focused evidence

- Content tests in
  `packages/features/content/tests/blocs/composition/slots/` cover direct and
  composed output, nesting, empty/multiple outputs, aggregate counts, defaults,
  forwarding, native input contracts, cycles, budgets and eight Page consumers.
  Publication refusal cases compare state before and after the rejected write.
- Repository tests in
  `packages/features/repository/tests/collections/admission/evolution/catalogue.test.ts`
  exercise visibility-only stable evolution. The authoring `visibility.test.ts`
  verifies wildcard exports through remote preparation.
- `packages/features/repository/tests/collections/installations/upgrades/impact.test.ts`
  covers filtered provenance, pinned cursor invalidation, Page bytes/revisions
  preserved by a reviewed visibility upgrade, and isolation from another instance.
  Exact inventory contexts distinguish renamed draft paths containing `/published/`
  from the published Page snapshot; provenance does not infer state from path prefixes.
- Signed HTTP tests in the Provider's Content editing `slots.test.ts` check
  diagnostic transport, unchanged refused business state, contextual hidden choices,
  non-administrator denial and foreign-instance denial. Preparation recovery tests
  exercise quota exhaustion, shared workspace kinds, discard, expiry and isolation.
- The broad focused run passed 1,740 tests with one browser opt-in skip and no
  failures (6,200 assertions, 292 files). A final rerun of the two signed HTTP slot
  tests also passed. Eighteen additional performance-plan, export and CLI cases
  passed after adding the contextual catalogue scenario. The final provenance
  refinement passed all 67 upgrade/usage tests and performance fixture tests.
  After the environment restart, all 35 primary regressions passed again.

The original temporary logs disappeared when the execution environment restarted;
the counts above record completed observed runs. Resumed logs are retained under
`artifacts/slots-catalogue-*.log`; static reports remain in `artifacts/check-all/`.

## Workspace verification

The initial and final `bun run check` runs both passed all ten checks. The final
architecture scan took 47.6 seconds; its separate unit test has a hard-coded
15-second timeout and fails in the broad suite on this checkout.

The global `bun run verify` was run with Docker, Chromium and local listeners.
It found missing contextual catalogue performance scenarios and stale assertions
about Provider versions and wildcard exports; these were corrected and the
affected tests rerun successfully. The final performance TypeScript check passes,
and the full plan has 313 executors and 1,586 scenarios with no missing definitions
or budgets. The compatibility harness passes with `measuredPerformance: false`.

Some acceptance commands use bare test selectors that also discover
`artifacts/worktrees/…`. Their missing dependencies/workers cause unrelated
failures in old checkouts. Those worktrees and the shared verification harness
were not modified. Main-checkout browser capture journeys, real Mongo Content
refusal/recovery tests and native maintenance HTTP/HTTPS tests pass. Both candidate
images build, native Control monitoring passes, and the reviewed 1.0.25 system
upgrade passes rollback, interrupted activation and restart recovery while
preserving Registry, accounts, PATs, Pages and receipts. The compatible 1.0.25
Forms upgrade also passes SIGKILL, rollback, replay and committed-write recovery.

Global verification is not green. The initial run was interrupted by an execution
environment restart after the native recovery and account-event journeys passed.
The remaining acceptance steps passed with explicit main-worktree paths and
rebuilt images containing the final provenance refinement: Forms, both publication
journeys, full browser backup/rollback/restart and two-Edge invalidation, and TLS
before/after restart. TLS required an explicitly free disposable subnet because
Docker's automatic address pools were exhausted, plus an explicit test path inside
the container. An execution-only Docker wrapper reused the existing conflict
selector; no pre-existing network or shared harness source was changed.
This task does not qualify a production release.

## Cost and remaining limits

Page reference validation performs one complete Bloc catalogue read instead of
two; hidden eligibility and contract lookup share it. Composition definitions are
prepared once per document. Usage provenance uses the already fenced snapshot,
adds no persistence call per reference, and participates in the existing result
byte budgets. Existing large inventory scan tests retain bounded pagination.

An indicative local microbenchmark used 1,500 validations per variant: direct
validation measured 206 microseconds before and 154 after, and composed validation
167 after. These non-isolated samples ran alongside verification, so they establish
neither a speedup nor production latency budgets. No real performance campaign was
run. The performance harness adds all seven required contextual catalogue variants;
its lifecycle oracle checks exact choices before/after parent publication.

Security review covered changed HTTP access levels, instance scope, bounded
diagnostics and expansion, filtered cursor integrity, and refusal atomicity.
Memory and Mongo adapter fake tests cover the changed content paths; real Mongo
and native browser/Docker journeys belong to global verification.

The new slot validation state machine is 183 lines. Its request-local budget,
native ownership and expansion lifecycle remain together deliberately; acceptance,
forwarding, consumption, diagnostics and resolver concerns are separate files.
The 183-line upgrade planner keeps issue provenance beside plan construction
rather than introducing a separate helper solely for those seven added lines.
Repository shape checks report no blocking directory fanout errors.
