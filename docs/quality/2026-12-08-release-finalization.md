# Ulvia 1.0.26 release finalization — 2026-12-08

Implementation revision: `dd16932fa`. The task started on 2026-12-07 and completed
functional verification after midnight in Europe/Paris on 2026-12-08.

## Documentation and installation

The original 2026-11-26 MCP/Code Mode proposal is preserved as historical design
evidence and links to the completed real-agent campaigns, including the identical
matched panel. It is not the current runtime architecture or a claim that no
comparative measurements exist.

[Agent installation](../development/agent-installation.md) supplies a short prompt
that installs the SDK in a persistent directory, then reads its packaged SKILL.md.
The SDK README also includes a copyable prompt. Interactive setup requires local
Node.js 22+ execution on the browser's computer. PAT entry stays in the browser
form. Before npm publication, use the built local SDK tarball instead of assuming
the requested npm version exists.

## Docker validation and the retirement boundary

The two CLI acceptance fixtures now use the existing bounded disposable network
allocator with exact Compose ownership labels and private/instance separation.
When Docker's default pools are exhausted, it excludes configured subnets and
host/VPN routes before attempting at most four atomic allocations. It never
prunes another project or changes daemon configuration. Only networks created by
the fixture are eligible for its additional cleanup. Production network policy
and instance configuration are unchanged.

Once networking was available, the original historical-upgrade test exposed an
outdated success expectation: the new build deliberately does not implement the
retired MCP-bound exact releases. It must not bypass that implementation matrix.
Unsupported releases now have a typed internal refusal; the maintenance command
and CLI preserve the safe `PROVIDER_RELEASE_UNSUPPORTED` diagnostic without
printing source-state details or credentials.

The native binary tests retain both proofs:

- The current CLI survives partial Forms migration, Provider death and death after
  traffic opening against an explicitly compatible target from the pinned 1.0.25
  revision `9a271c3618a895d9567c7e5c391da635c8ebab2f`. Image revision/version
  assertions remain enabled. This does not certify old-state compatibility with
  the 1.0.26 Provider.
- The current 1.0.26 candidate refuses the retired installed releases before data
  migration, reports that exact refusal, restores the old binary and preserves
  Forms, receipts, retained files and runtime keys. The maintenance journal is
  cleared and no migration-output directory is created.

An existing installation selecting retired exact releases still requires fresh
state or an explicitly reviewed migration. This task does not rewrite selections,
reintroduce MCP execution, reset a live instance or authorize a deployment.

## Validation evidence

Logs are retained under the task worktree's `artifacts/release-ready/`:

- Frozen dependency installation; initial and final static checks: 10/10 pass.
- Focused network and implementation-support checks: 10 tests, 65 assertions pass.
- SDK archive installed with npm `--ignore-scripts --offline`: packaged SKILL.md,
  runtime paths and version verified. Node consumer confirms shared client/error
  identity and refusal after profile replacement/logout using isolated fake state.
- Final full `bun run verify`: exits successfully. General suite: 4,903 pass,
  zero failures. Both binary-upgrade journeys pass together with 388 assertions.
- Real Accounts and Forms journeys, publication refusal/correction and status-outage
  recovery, fresh shared-stack browser setup with backup/rollback/restart/two Edges,
  and both real ACME/TLS journeys pass. The fresh browser journey takes about
  252 seconds on this host; this is functional validation, not a latency budget.
- The earlier failed verification is retained as `verify-first.txt`; it is not
  substituted for the final successful `verify.txt`. No unrelated Docker networks
  were deleted and no paid model campaign was run.

The 161-line fresh-stack browser journey remains cohesive; its extra cleanup is
kept beside the resources it owns. No blocking directory-fanout errors remain.

The complete final `build --version 1.0.26` runs after this evidence commit.
Its immutable CLI receipt binds the source revision, image identities, catalogue,
CLI, SDK and plugin archive hashes. Publication is a separate authorized operation;
a successful local build does not mean npm publication or plugin approval.

## Subsequent performance campaign

Performance measurements run separately after verification and release building,
without concurrent heavy development checks. The current plan contains 1,542
scenarios; 1,529 IDs also exist in the pinned 1.0.25 plan, and 13 are current-only.
The reference is restricted to that common panel. Public-cache measurements use
the same sample/epoch settings on both sources and grant no capability coverage.

Retain raw failures, source/image pins, seals and eligibility findings. Exact
contract and inventory changes may prevent the native strict regression comparison;
never rewrite that evidence or combine different-panel totals to claim a gain.
Completed timing results and the derived UI are separate from this functional
release-validation record.
