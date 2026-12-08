# Control monitoring

`@bernouy/monitoring` owns `ulvia/cms.monitoring@1.0.0`. It is independent of
instance diagnostic retention and the operator-only `ulvia/cluster.logs` contract.
The SDK inventory generates its admitted release, documentation, manifest claim
and implementation support entry. The Provider manifest is `2.1.0`.
An explicit system upgrade includes the new Monitoring contract in its reviewed
target; ready startup never changes an approved plan. New ordinary and Control system plans include
machine ingestion; installation-wide reads still require persisted Control
identity and a current administrator grant. A running image does not implicitly
upgrade existing approved selections.

## Authority and reads

The Provider injects Hosting's `ControlAuthority`, a separately scoped read-only
journal federator and one process-wide `MetricsWindow`. Query and detail inputs
name at most sixteen instance sources. Mongo readers operate directly on exact
instance journals without opening idle tenant runtimes. Signed pagination cursors
are bound to the Control monitoring scope and query; an operator cursor cannot
be reused here. Source failures preserve explicit partial coverage.

Administrator authority is rechecked after reads. Ordinary CMS administrators,
machine actors and delegations cannot read installation-wide logs or metrics.
The operator transport and its fixed authority are unchanged. Metric batches
accept only the authenticated Edge machine and derive the instance identity from
verified invocation context. Caller inputs cannot select another tenant or emitter.
The native Monitoring selection is protected by exact installation, version and
digest. Edge starts collection only when its trusted hosting report claims that
native implementation, so selecting a third-party contract cannot receive shared
host process telemetry.

## Measurements and limits

Each tenant Edge handler records one unsampled completion, including cache hits,
4xx and 5xx responses. Routing, context admission and body streaming are outside
this timing boundary. The request path adds no database operation or internal
HTTP call; it updates fixed counters and one of eighteen duration bins. Context
creation adds one capability lookup. Once per thirty seconds, the collector
sends a bounded batch through its admitted contract. The batch queue holds eight
entries, retries exact bytes and IDs, expires old retries and reports losses.
Shutdown waits at most five seconds for its final flush; one already dispatched
command retains the Gateway's own transport deadline.

The Provider retains a process-local rolling hour, at most 256 instance sources,
32 reporting Edge processes, 131072 idempotency receipts and minute buckets. This supports 512 emitters
at three batches per minute for an hour; larger context/process combinations
share the same receipt budget. Expiration work runs at most once per second. State
is lost on Provider restart, with a new collection start timestamp. This is
operational monitoring, not a durable historical metrics database. Missing
points and stale sources must never be rendered as measured zero traffic.
CPU is relative to one core; RSS and CPU are shared-process measurements and
must not be attributed to individual logical instances.

Query UTC minute-aligned exclusive windows with intervals divisible by sixty
seconds. P95 comes from merged histogram populations; durations are capped at
120 seconds. Source freshness, collection start, rejection counts and dropped
requests are part of the output. Allow collection/transport lag when interpreting
recent completed minutes.

## Local acceptance

The disposable Docker journey uses current local images, a private Registry,
multiple logical instances and a controlled DNS fixture. It performs real
creation/replay, instance pagination, failed and successful TXT verification,
zone admission, primary-domain election/redirection and disable operations.
It also verifies cross-instance journal reads, typed authorization refusals,
real HTTP metric delivery, shared-process readings and Provider restart.
It does not publish to the public Repository or modify a deployed Control.

```sh
bun run infra/images/build.ts build --version 0.1.0-control-monitoring all
ULVIA_RUN_CONTROL_MONITORING=1 \
ULVIA_INSTANCE_EDGE_DOCKER_IMAGE=docker.io/cyaxis/ulvia-edge:0.1.0-control-monitoring \
ULVIA_INSTANCE_PROVIDER_DOCKER_IMAGE=docker.io/cyaxis/ulvia-provider:0.1.0-control-monitoring \
bun test ./tests/integration/monitoring/journey.docker.test.ts
```

`bun run verify` builds its own isolated candidate tags and runs the same journey.
The performance plan has explicit scenarios and budgets for all six capabilities;
use exact `monitoring.lifecycle.*` scenario IDs for scoped measurements.

Authored Control collections remain external application artifacts. Their
examples and bootstrap are installed through the ordinary Repository and
Installations APIs; this package ships no dashboard or prefabricated collection.
The browser runtime exposes its existing synchronized-state helpers to authored
Bloc behaviors for bounded local projections and controls. Capability requests
continue through declarative queries and mutations.
