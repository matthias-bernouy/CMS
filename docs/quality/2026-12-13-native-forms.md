# Native Forms runtime review — 13 December 2026

Forms now derives submission identities from verified native Source claims and
uses the native Gateway for initiator capture and durable Events publication.
The ordinary host selects this composition when native selection state exists.
This checkpoint does not complete Source-only startup or fresh provisioning.

## Identity and authorization

- Browser replay identities preserve the immutable v1 installation/subject
  framing. Source and delegated identities include the originating Source ID,
  even when two Sources share an opaque installation ID. Code release and key
  rotation do not change that principal. Missing/malformed claims, foreign CMS,
  site, account or runtime and system actors refuse before submission receipt IO.
- Browser initiators are captured through `ulvia/cms.events:initiators.capture`
  under the actual Core delegation. Forms never mints another implementation's
  proof or substitutes machine authority for missing/expired delegation. A nested
  delegated submission without an onward ticket refuses; adding recursive
  delegation requires a separate protocol decision.
- Background publication uses the code-bound Forms machine dependency, with
  exact current Source/account/runtime/endpoint checks and recorded causation.
  Only the opaque proof is retained with accepted answers. No browser token or
  delegation ticket is persisted in that intent. An unchanged event definition
  retains its existing definition identity; a changed declaration or installation
  refuses instead of reassociating retained work.
- The implementation adds one mandatory Events capability and a narrowly scoped
  delegation policy on the two submission capabilities. The reviewed Forms
  release is `3.0.1`. The explicit Forms 1.x retirement recipe now names that exact
  target; archived releases and collection dependency ranges remain unchanged.

## Real journey and refusal evidence

`tests/integration/gateway/source-forms/ordinary.mongo.test.ts` uses the ordinary
listener, actual Source credentials, isolated Mongo and the native Gateway:

1. Select the installed Forms Source through native Installations, then create,
   publish and open a form. Remove predecessor selections after composition.
2. Publish a Workflow whose Content page title comes from the resolved form answer
   schema. The compiler correctly requires a compatible `minLength` constraint.
3. Refuse an administrator request signed with the actual Source-owned forward
   key but lacking Core delegation, an invalid answer, denied initiator capture,
   and foreign CMS/site invocations. Submission count remains unchanged.
4. Capture one genuine user initiator, interrupt actual Events publication, and
   accept exactly one durable submission. Replaying it captures no second proof.
5. Recreate the host, retry publication, deliver the event and execute the Workflow.
   Verify user provenance, the exact form/version schema descriptor and the page
   title. An anonymous submission also succeeds after deleting the trigger.

The final scoped Forms/CLI run passes 27 tests with 298 assertions across 11 files,
including both predecessor versions and the real native journey. All ten static
checks pass. The earlier related native Workflows, Installations and Events HTTP
regressions also pass. Evidence logs live under
`artifacts/source-refactor-2026-12-13/forms-native-*.log` (ignored local artifacts).
Final aggregate verification is recorded separately; these scoped runs do not
constitute an exact candidate-image upgrade or rollback proof.

An additional declaration-identity regression pins the event ID, schema,
sensitivity and filter keys against archived Forms `1.1.0`. These are the fields
used by the stable Event definition identity, so this native policy change does
not itself invalidate retained Forms Event intents/proofs. The four contract
tests pass with 45 assertions. This structural check does not replace the real
predecessor-image upgrade and retained-proof journey.

## Cost and remaining boundaries

- A write-free warm public definition read measures 81 Mongo reads, zero writes,
  zero Source catalogue reads and 61,773 response bytes across the actual host's
  connections. Submission performs one successful initiator-capture HTTP call;
  exact receipt replay performs none. This is measured current cost, not a
  before/after improvement claim. Fresh native authorization remains expensive.
- Submission admission counters, replay nonces, bounded worker batches (25),
  document size limits, expiry and retry leases retain their existing behavior.
  No new payload, proof or runtime metadata cache is introduced.
- Forms runtime composition is shared with the explicit predecessor path; native
  principal/Event adapters have no predecessor selection or connection lookup.
  The ordinary host still needs its historical assembly to open and is restored
  to that state before this test's recreation. Source-only bootstrap, remaining
  Installations ports, independent processes, mTLS and sealed release proof remain
  required. The host's existing large assembly remains cohesive during extraction;
  this change adds only the native Forms branch.
