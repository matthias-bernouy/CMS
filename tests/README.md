# Workspace tests

Cross-component and image tests live here. Package-owned unit and integration
tests remain in the owning package's `tests/` directory; architecture and CI tooling tests remain in
`quality/`.

- [`performance/delivery`](performance/delivery): candidate-image and network-probe checks; the full Docker budget runs with `bun run tests/performance/delivery/run.ts`.
- [`performance/repository`](performance/repository): catalogue HTTP and admission work budgets.
- [`images/edge`](images/edge): stateless Edge image boundary checks.
- [`images/provider`](images/provider): stateful Provider image boundary checks.
- [`images/repository`](images/repository): image boundary,
  real CMS-container restart and account-authorized CLI publication tests.
- [Agent integration](integration/agents/README.md) checks the Studio browser flows.
- [Sandbox integration](integration/sandbox/README.md) checks native snapshots, image ownership and atomic quotas.
- [`integration/instance`](integration/instance/README.md): the complete local
  instance journey, including SDK/PAT, collections, files, Provider connections,
  observability, rotation and revocation.

Run from the workspace root:

```sh
bun run test ./tests
```

`bun run verify` includes the shared-hosting browser/TLS acceptance and static
performance-plan guards. Timed delivery budgets run separately under `bun run perf`.

Static image checks run without Docker. Container journeys are opt-in and skip
unless their image variables are supplied. With matching local images built:

```sh
ULVIA_INSTANCE_EDGE_DOCKER_IMAGE=docker.io/cyaxis/ulvia-edge:0.1.0-integration \
ULVIA_INSTANCE_PROVIDER_DOCKER_IMAGE=docker.io/cyaxis/ulvia-provider:0.1.0-integration \
bun run test ./tests
```

See the [instance suite guide](integration/instance/README.md) for prerequisites
and image build commands. Dockerfiles and packaging remain under `infra/`.
