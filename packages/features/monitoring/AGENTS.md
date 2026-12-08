# @bernouy/monitoring

- Own bounded HTTP metric batches and the Control monitoring facade, separately
  from diagnostic journals. Never infer request rates from retained log counts.
- The runtime binds ingestion to the authenticated instance and fixed machine
  identity. No input instance or service selector grants ingestion authority.
- Installation-wide reads require persisted Control identity and a fresh current
  administrator grant, before and after the read. Ordinary administrators,
  delegations, Provider identities and routing credentials cannot read them.
- Reuse journal read ports without granting or mounting the operator-only
  `ulvia/cluster.logs` contract in a CMS runtime.
- Bound cardinality, batches, retries, histograms, time windows and query output.
  Expose coverage, collection start, rejection and loss; missing data is not zero.
- Process CPU and memory describe shared processes, never logical CMS instances.
  Runtimes inject process measurements; this feature reads no environment or OS.
- No prefabricated collection, Page, production adapter or listener belongs here.
