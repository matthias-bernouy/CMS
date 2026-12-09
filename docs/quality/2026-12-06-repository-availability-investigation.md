# Repository availability investigation — 2026-12-06

## Scope and evidence

Read-only investigation of the Cyaxis support ticket using the connected Cyaxis
and Repository instance journals, their selected contract documentation, and
checkout `4e064dcfd`. Times below use Europe/Paris (UTC+1). The journals identify
Cyaxis as `instance:98259b56-f265-83c1-a618-73b9f26d5bcb` and Repository as
`instance:cbf06385-87f9-4fe4-8885-ed255562d212`.

No production publication, retry, installation, configuration change or deployment
was performed. Existing working-tree documentation changes were left untouched.
Local source analysis does not establish the running production image identity.
The ticket's weekday labels are incorrect: 6 December 2026 is Sunday. Correlation
used numeric dates, UTC conversion and exact trace identifiers.

## Confirmed findings

### Publication status can time out while waiting for a filesystem lock

On 6 December, the Repository journal records `FilesystemLeaseBusyError`
(`Filesystem lease is already held`) for `publication-build-status` at 21:21,
21:54, 22:16 and 22:58. These are Provider errors with status 503. On those same
traces, the Repository Edge had already returned 502 after 15.75–16.01 seconds.
The failed status read is not proof that the durable build failed.

Representative Repository log IDs:

| Paris time | Provider lock error | Earlier Edge completion |
| --- | --- | --- |
| 21:21 | `9882cfbc-e272-46f2-8d6a-9a89e47b83ac` | `bcb5ccb5-80e9-41da-97bd-e39664650006` |
| 21:54 | `c865c895-14cb-400b-8862-a24d757d0d3a` | `4bb928b7-07f8-44a0-8ef8-dacf870517df` |
| 22:16 | `614f1e20-e3ff-48a3-b5b0-b7bdebcdcca2` | `50b8a4a7-8f2b-4651-8ab8-a2d89b616533` |
| 22:58 | `b2efea3f-5549-499a-b9ae-3a0d77297630` | `6a45af75-839b-4c08-86c9-391ebca82ea8` |

The local [status capability](../../packages/features/repository/src/application/registry/capabilities/builds/publication-build-status.ts)
authorizes the upload before reading the operation. [Upload authorization](../../packages/features/repository/src/repository/capabilities/uploads.ts)
uses the exclusive namespace ownership fence; the runtime supplies its
[filesystem implementation](../../packages/runtimes/ulvia-provider-server/src/runtime/stores/repository/registry.ts).
The [lock helper](../../packages/features/repository/src/repository/filesystem/core/lock.ts)
waits up to 30 seconds, while the [Gateway transport](../../packages/platform/gateway/src/invocation/http/transport/HttpGatewayTransport.ts)
defaults to 15 seconds. The production error stack names the same lock helper,
but does not record the lock path or holder.

The local finalization path also holds namespace and Repository fences while
admitting/storing a release. [Collection storage](../../packages/features/repository/src/repository/filesystem/artifacts/collections.ts)
loads all collection metadata before filtering the relevant history. This is a
concrete work-amplification candidate inside the critical section, not a measured
production explanation of which holder caused these waits.

### The approximately 21-second publication failure is explained by one trace

Trace `61378526-fa8e-4254-99c8-a2ef8f54d115`, 5 December at 21:29:

1. Cyaxis accepts durable publication operation
   `01a247e5-c0e4-766a-87a3-9680df9ebd4b`.
2. The Repository accepts the build and an initial status query succeeds.
3. A later status query spends 15,003.79 ms in Gateway dispatch and fails with
   `transport_failure` (Repository log `986566bc-8b7c-4583-8b1d-17696beca93f`).
4. Cyaxis receives HTTP 502 on `/v1/uploads/build-status` after 16,206.35 ms
   (log `8e53ed1f-bc1c-4870-887b-04eb4e3e81bb`). Its publication worker fails
   with `CORE_UNAVAILABLE` after 21,539.66 ms
   (`ab94a226-e768-4f78-b18f-23561af4f2af`).
5. About 15 seconds later, the Repository Provider logs the lock failure
   (`6821a7b2-cd20-4b89-b7d9-8928158edbd7`) on the same invocation.

This is accumulated work plus a 15-second status transport deadline, not evidence
of a fixed 21-second publication deadline. The local publication connection has
a 120-second request timeout and its build polling loop permits 15 minutes, but
a failed poll exits that loop. The authoring layer wraps uncertain publication
failures as `publicationState: "unknown"` and maps them to `CORE_UNAVAILABLE`.

For 23 November through 6 December 23:00, retained Cyaxis logs confirm the ticket's
58 warning and 10 error publication failures. The same interval contains 65
Repository `publication-build-status` failure records; not all 65 details were
inspected or attributed to a single cause.

An inspected error-level case is different: at 21:30 on 5 December,
`GET /v1/info` returns 503 in 5,020.49 ms, then the operation fails with
`OPERATION_FAILED` in 5,133.38 ms. Transport log:
`419e28e5-a318-4ba6-8e3a-3760f98b726a`. This is failure before the publication
recovery wrapper, consistent with the differing error classification.

### Mossa 1.3.0, 1.3.1 and 1.3.2 were not reported missing

All three client failures are `AbortError: The connection was closed.` Their
enclosing Cyaxis `list-available-collections` invocations fail at 15.03–15.05
seconds. The Repository logs HTTP 200 for the exact Mossa downloads:

| Version | Cyaxis download failure | Repository HTTP completion | Repository log |
| --- | --- | --- | --- |
| 1.3.0 | 477.71 ms | 200, 1,233.26 ms | `62f95957-8e46-4efc-a8d2-5a522d988855` |
| 1.3.1 | 4,181.97 ms | 200, 8,975.23 ms | `3a39888c-c5b5-46e7-9f48-9622e610a1ca` |
| 1.3.2 | 4,420.34 ms | 200, 4,710.67 ms | `4d6c9ac4-ee98-46df-b58b-4f719c85fa9e` |

These are cancellation of the in-flight download when the enclosing operation
exhausts its budget. A server-side 200 journal entry does not prove receipt of
the complete body by Cyaxis. There is no 404 evidence in these three cases.

### The 10-second read timeout is explicit, but is only one deadline

[getRepositoryBytes](../../packages/features/repository/src/repository-http/getBytes.ts)
uses `AbortSignal.timeout(10_000)` combined with the caller's signal. It has no
automatic retry or timeout option. It serves catalogue, search and metadata
reads; other publication/download transports have different deadlines.
Increasing this constant alone leaves the enclosing Gateway's 15-second limit.
`repository.request.failed` records failed fetches, including caller cancellation;
HTTP error responses instead appear in `repository.response.headers`.

## Recovery and corrective work

- Inspect `get-publication-operation` with the original operation ID, preparation
  ID and expected digest. A failed CMS operation is terminal and does not prove
  the remote release is absent. Verify the exact remote coordinate and digest,
  then retained source release digest through the authorized source-read API.
- After access is restored, recovery may retry the same preparation and digest,
  with a new idempotency key for a fresh durable attempt. Do not change version
  or source to resolve uncertainty. Preparations expire after seven days; expired
  ones require preparing the original exact source again. No retry was executed.
- Prioritize bounded status authorization and shorter finalization critical
  sections while preserving ownership/revocation fences. Measure lock wait,
  hold time and metadata work before selecting a specific implementation.
- Make status polling tolerate bounded transient failures without losing the
  durable remote build identity. Expose a reliable reconciliation path for unknown
  outcomes. Add bounded read retries only within an explicit end-to-end budget.
- Preserve a typed Repository failure classification across Authoring and
  Installations, with safe status, phase, duration and cancellation attribution.
  A new `REPOSITORY_UNAVAILABLE` error requires explicit contract evolution and
  runtime selection; it cannot be inserted into retained schemas silently.

## Remaining limits and validation

Connected tools expose instance journals, not host CPU/RAM, event-loop lag,
storage latency, proxy logs, or the exact deployed image. The observed lock
contention and deadline failures are established; a single cause for every
catalogue/search outage, the lock holder, and actual outcomes of all uncertain
publications are not. Journal counts are not request rates or latency metrics.
Three observation-refresh warnings also report installation revision conflicts;
their causal contribution was not established.

This task changed documentation only. No application tests, build, `check`,
`verify`, or performance campaign were run. Validation covers live correlated
journal reads, source inspection, local report links and `git diff --check`.
