# Ulvia client review fixes — 2026-12-07

The four reviewed defects were reproduced independently, covered by executable
regressions, and corrected in the persistent ulvia-http-sdk worktree. No real
credential was printed or included in the distributable package.

## Connection commit after expiry or cancellation

The initial reproducer paused the temporary profile write, expired the browser
session, saved a newer profile, then resumed the old write. The original code
replaced the newer profile despite already reporting expiry. Both expiry and
explicit cancellation now preserve the newer profile and leave no temporary file.

The writer checks the caller signal and absolute deadline after the asynchronous
temporary-file write. That final check and atomic rename execute in one synchronous
turn, preventing cancellation callbacks from interleaving between authorization
and commit. The successful path has no asynchronous cleanup after rename; the
browser helper records success as soon as the committed save returns. Only this
small, infrequent metadata rename is synchronous; payload writes remain async.

Tests: packages/runtimes/ulvia-client/tests/onboarding/persistence.test.ts and its isolated
writeRace.ts fixture, plus config.test.ts's elapsed-deadline test. Each delayed
write fixture runs in its own subprocess so mocking filesystem I/O cannot affect
other tests. The original expiry reproduction now reports replacementOverwritten
false (expiry-after.json).

## Download cleanup

An errored stream rejects reader.cancel(). The previous finally block then skipped
lock release, descriptor closure and partial-file removal. Nested finally blocks
now attempt all cleanup stages, and a cancellation rejection cannot mask the
original stream or file-open failure. Existing output files are preserved.

Tests: packages/runtimes/ulvia-client/tests/download.test.ts covers a stream that emits
bytes then fails, cancellation rejecting after output EEXIST, and complete output.
The original probe now observes no partial file and no locked stream.

## Non-JSON HTTP errors

Strict parsing still applies. Invalid response JSON is converted into a structured
UlviaClientError with the HTTP status and x-ulvia-request-id. Failed HTTP responses
use http_error; malformed successful responses use invalid_json_response. Raw HTML
or plain-text bodies are not copied into the error. Valid error code, retryable
flag and domain output are retained, and response size bounds remain enforced.

Tests: packages/platform/client/tests/transport-errors.test.ts covers HTML 401, text 503,
malformed JSON 502, malformed success, ordinary JSON/empty errors and byte bounds.
The original HTTP 503 probe now retains both status and request ID.

## Cancellation during shared schema discovery

call() rejects already-aborted callers before credential resolution or discovery.
The signal also covers describe/discover transport and waiting on prepared plans.
Each shared load tracks its waiting callers: one caller leaving does not abort a
survivor, while its last cancellation aborts the underlying metadata request.
Abandoned loads retain their bounded pending slot until they actually settle and
cannot populate memory or disk caches. Caller cancellation preserves reusable
plans instead of clearing another caller's cache.

Tests: packages/platform/client/tests/cancellation/client.test.ts and pending.test.ts cover
zero-request pre-cancellation, transport cancellation, surviving shared callers,
cache reuse, pending limits and ignored-transport-abort fencing. Existing prepared
cache and credential-generation tests continue to pass. No automatic retry added.

## Validation and release

- Initial check: ten static checks passed before changes.
- Regressions failed on the original code (regressions-before.txt and the separate
  persistence-before.txt). The initial download defect also triggered Bun's
  unclosed FileHandle diagnostic; the fixed suite has no leaked-handle failure.
- Final focused suite: 64 passed, one optional native-Docker test skipped,
  333 assertions. Includes the real in-memory HTTP Gateway, revocation/demotion,
  foreign PATs, streaming, idempotency, actual Chromium form submission and caches.
- Actual Node distribution: native-checks.json confirms connect, refusal, reuse,
  cancel, private profile permissions and no PAT output on essai.localhost:18400.
  Tests used a dedicated profile and did not modify the user's global connection.
- Native parallel reads: eight business queries still use one schema request and
  eight business requests, with no business mutations (native-shared.json).
- SDK @cyaxis/ulvia-sdk 1.0.0-experiment.13 rebuilt and packed. Private Ulvia plugin
  0.1.4 uploaded to the existing plugin identity and read back. One skill, existing
  icon/presentation, no MCP server, no OAuth. The standalone skill uses the same
  corrected SDK. Package, account and source hashes are retained beside this report.
- Formatter, TypeScript build, skill frontmatter and git diff whitespace checks pass.

The seven-entry core directory includes a small dedicated pending-description
helper. client.ts is 173 lines (INFO, under the 180-line review threshold); keeping
its related client facade methods together avoids an artificial split. No new
blocking directory-fanout or file-size diagnostic was introduced.

## Complete repository verification

The complete command finished with exit code 1 after running all stages. The
retained log reports ten static checks passing, 4888 default tests passing and
zero default-test failures. Native image publication, collection styling,
Chromium capture/isolation, content recovery, Mongo domain tests, performance
harness compatibility, maintenance presentation, real Accounts and Forms journeys,
and both fresh/restarted TLS phases passed.

Exactly two diagnostic stages failed before their functional journey could run:

- Historical Forms crash-upgrade: Docker could not create its private network.
  The operator log is artifacts/upgrade-crash-m0hCWZ/cli-0.log.
- Fresh shared-hosting Edge smoke: Docker could create the first network but could
  not allocate the second.

Both report “all predefined address pools have been fully subnetted”. This is the
same environmental limit recorded before this task; no unrelated Docker network
or user installation was removed. It prevents claiming a completely green
repository verification, while the review-specific regression and native SDK
checks pass. verify-job.json records start, finish and exit code; the failed
initial service launch without Bun on PATH remains in verify-launch-failed.txt.

Source hashes were checked after verification: task sources were unchanged.
The current instance remains available at http://essai.localhost:18400 and its
stored connection was not changed by package/skill updates. No paid model trial
or new token/latency benchmark was run for these correctness fixes.


## v1.0.26 integration

The sections above record validation of the experimental SDK worktree before
integration; those counts are not evidence for the combined checkout. The native
HTTP SDK, private browser PAT flow, regression tests and benchmark harness are
integrated on top of the existing v1.0.26 changes. Plugin packaging metadata and
icon are versioned under infra/client-sdk/plugin, with a builder consuming the
SDK distribution. The SDK build now defaults to experiment.13.

The combined checkout passed 73 focused tests with 382 assertions, with the
optional native Docker journey skipped. Its Node consumer verified shared public
class identity, credential replacement and logout before network access. The
plugin archive was rebuilt from tracked sources. Full integration verification
is recorded in artifacts/integrate-sdk-20261207 in the integration worktree.


### Combined integration results

The combined production code at 5bee1c606 passed ten static checks, 4962 default
tests without failures, the browser/Mongo journeys, Accounts, Forms and both TLS
phases. The separate installed SDK journey passed 43 assertions using real Node,
Edge, Provider and MongoDB. Its first attempt lacked the documented installed
consumer directory; after offline tarball installation, the full journey passed.

Full verification exited 1 in three diagnostic stages: two existing Docker
address-pool allocation failures (historical upgrade and fresh shared hosting),
and publication tests added on v1.0.26 still requesting removed OAuth/MCP routes.
Those two publication tests were then migrated to SDK/PAT, preserving receiver
refusals, unchanged sources/installations, keyed operations, seven failed status
polls, restart recovery, exact retry without another build, and the 16-second
publication budget check. Native refusal status 422 is asserted. Both scenarios
passed on the exact candidate images from the full integration verification;
the refusal/correction/install scenario passed 74 assertions. Static checks were
repeated after porting the tests. The full 4962-test campaign was not repeated for
these test-only changes. Its initial MCP-route failures remain in the retained log.

The three production SDK JavaScript bundles are byte-identical to the validated
experiment.13 distribution. Integration also preserves the historical MCP-specific
benchmark probes for use with MCP-enabled baseline images; the current CMS
publication journeys use native HTTP SDK calls. The main checkout's pre-existing
documentation work is outside these integration commits. Raw integration evidence
is retained under artifacts/integrate-sdk-20261207 in the isolated integration
worktree. No npm release, Docker publication or new model measurement was run.
