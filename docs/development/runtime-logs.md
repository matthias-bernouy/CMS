# Runtime logs

Edge and Provider operator diagnostics use structured stdout/stderr.
Repository instances use those same runtimes and their own instance journal.
Instance diagnostics are collected through the selected Observability contract.
Read an instance journal through the selected `ulvia/cms.observability`
HTTP capabilities: `logs.query` lists filtered summaries, `logs.get` loads
one entry and `logs.aggregate` returns bounded counts. These reads require a
current administrator in that instance. See [observability](../architecture/observability.md#consultation)
for filters and pagination.

Inspect the shared runtime container output with:

```bash
ulvia logs --filter component=provider
ulvia logs --filter service=edge-1 --follow
ulvia logs --filter component=proxy
```

No observability administration Page is bundled. Journal filters run in the
selected Provider rather than on downloaded journal files. Shared runtime
stdout/stderr contains startup and operator diagnostics; it is distinct from
each instance's journal. Application file
journals and per-runtime `ULVIA_LOG_*` settings have been removed.

See [CMS observability](../architecture/observability.md) for authority, bounded
collection, retention, pagination and delivery guarantees.

Each runtime injects a logger into coarse HTTP and process boundaries. Instance
loggers collect into their authenticated instance journal. The HTTP runner keeps only the current `requestId` in asynchronous
request context; this enriches nested records automatically without creating a
global logger or passing request metadata through domain APIs. The Edge
forwards the same `x-request-id` to the Provider, and the Provider runtime
forwards it to repository requests through an injected transport. Provider operation identifiers
such as `x-ulvia-request-id` remain separate because they describe a durable
operation rather than one HTTP journey.

Use stable lowercase event names such as `provider.query.failed`; the static
logging check rejects dynamic names and prose on conventional logger receivers
and declarations typed as `Logger`. Put only bounded identifiers,
counts, statuses, durations, and safe classifications in attributes. Never log
request or response bodies, credentials, tokens, cookies, authorization
headers, personal data, or provider inputs. Create child loggers for durable
component scope. Request IDs and internal request-stage timings are attached by
the HTTP boundary; a request ID is diagnostic correlation only and must never be
used as identity or authorization evidence. Tests that intentionally suppress
diagnostics pass `NOOP_LOGGER` explicitly.
