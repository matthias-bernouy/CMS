# Control monitoring

The contract separates machine ingestion from administrator reads. Only the
authenticated `cms-edge` machine can append a metric batch for its own instance.
Only a current administrator of the persisted Control instance can query logs,
metrics or shared processes. User, Provider and collection delegations grant no
installation-wide monitoring authority. Authority is checked again after reads.
The operator-only `ulvia/cluster.logs` contract remains isolated.

Use Hosting's paginated instance list to choose at most sixteen instance IDs per
query. Paginate larger selections explicitly. Journal queries use signed cursors
bound to the query and Control monitoring scope. Preserve the exact filters and
window when following a cursor. Reset it when changing any filter. Inspect every
source status and `partial`; unavailable sources are not empty journals.
`logs.aggregate` counts retained diagnostics, never HTTP requests.

Metrics count unsampled completed Edge HTTP requests, including cache hits,
4xx and 5xx responses. Latency ends when response headers become available; it
does not measure streamed body completion. Durations are capped at 120 seconds.
P95 is the upper bound of a merged power-of-two histogram, with a final
120-second bucket; do not average percentiles. Client errors and server errors
are separate. A zero-request heartbeat has zero-valued latency placeholders;
those are not measurements. Render latency only for buckets whose request count
is positive. No paths, request bodies, accounts or credentials enter metrics.

Query UTC minute-aligned `from` and exclusive `to`, at most one hour old, using
an interval divisible by 60 seconds. Use completed minutes for stable comparisons.
Missing points represent missing observations, not zero traffic. Heartbeats
with zero requests represent an actual measured quiet period. Check `startedAt`,
source freshness, `droppedRequests`, `rejectedBatches` and `partial`. Collection
is a bounded process-local rolling window, lost on Provider restart; it is not
a durable historical monitoring database. A source unseen for 90 seconds is
unavailable. The implementation retains at most 256 instance sources, 32 Edge
processes, 131072 idempotency receipts and one hour of minute buckets. The receipt budget
covers 512 emitters reporting up to three batches per minute for an hour. Larger
combinations of per-Edge context limits share that global budget and can be refused.

Send each immutable batch with its original ID and exact bytes when retrying an
uncertain acknowledgement. A conflicting ID is refused without changing counts.
The Edge collector retains at most eight batches and reports dropped requests
after recovery. Capacity refusals must not be presented as complete coverage.

`processes.query` returns shared processes, independent of the selected instance
filter. CPU percent is relative to one CPU core and can exceed 100 percent;
resident memory is RSS. Samples older than 90 seconds are marked stale. Never
divide or label these shared-process measurements as per-instance CPU or RAM.
