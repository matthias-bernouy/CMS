# Repository performance

Run deterministic HTTP and admission-work budgets with the normal test suite:

```sh
bun test tests/performance/repository
```

The tests cover collection, contract and Provider catalogue pagination with
1, 256 and 1,200 releases, no artifact downloads while listing remote metadata,
four concurrent collection asset downloads, concurrent admission reuse, retry
following failure, changed digests, catalogue removal, the 1,024-release
installation catalogue limit, and fresh site-scoped installation revisions.
They assert work counts rather than fragile wall-clock limits. HTTP clients can
consume 1,200 releases; the CMS installation catalogue currently rejects more
than 1,024 instead of exposing a paginated UI contract.

Run the measured Repository journey separately:

```sh
bun run build
bun x tsc --project tests/performance/tsconfig.json
ULVIA_PERF_SAMPLES=3 bun run tests/performance/benchmarks/collections/repository/run.ts
```

It builds the current SDK bootstrap, loads its contracts and Provider manifest,
and admits an explicitly constructed small test collection. No bundled official
collection or production collection corpus is required.
An isolated filesystem Repository serves real loopback HTTP. Installed state
uses `MemoryCollectionStorage`; the reported storage counts are method calls,
not measured MongoDB operations. No public Repository or production mutation is
used. Current JSON and HTML reports are sealed in unique directories under
`artifacts/performance/supplementary/`. The full `bun run perf` command also runs this benchmark;
`verify` checks its harness without running the timed campaign.
These adapter benchmarks do not grant capability coverage.

The benchmark separates cold filesystem catalogue creation, the three catalogue types, bundle
and asset downloads, installed-state snapshots, graph/example validation, cold
available collections and warm listings for installed and empty sites. Median,
p95, request counts, bytes and storage reads are reported. Generous time
ceilings detect major regressions; they are not production latency objectives.
The warm-listing work budget requires one catalogue HTTP request, one site
read, one batched installed-summary read and zero full release or asset/bundle
reads for its one-installed-collection fixture.

The instance Docker journey also lists the newly published test collection twice
before installation and twice afterwards. It checks identical warm results,
verified browser-risk digests and fresh `install`/`current` actions, and records
authenticated timings. It also records identity, namespace claim, rejected and
valid collection preparation, publication, installation and private source-read
timings through the authenticated Edge/Provider flow. Existing authorization and instance-isolation checks
remain part of that journey.
