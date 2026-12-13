# Instance resource quotas

This feature provides bounded atomic reservation and usage accounting. It does
not yet expose an admitted public contract, choose Control authority, schedule
workers or prove their termination. Runtimes inject all authority and persistence.

An operator allocation sets explicit resource limits (finite or null where supported) and one currency.
The instance policy may only narrow those ceilings. Lowering an allocation keeps
existing reservations charged and preserves the saved local policy; effective
limits are their minimum. Disabling either policy refuses new admissions and
replays. No new administrator role is defined here.

Reservations belong to `(instanceId, installationId)`, not a contract name.
Verified Gateway context must supply that owner before this service is called.
Active reservation IDs deduplicate only the exact same request. Admission deadlines
never release resources. Cross-instance calls refuse before persistence; a foreign
installation cannot find or settle another installation's reservation.

The ledger is one versioned document per instance. The Mongo adapter uses exact
`_id` plus revision compare-and-swap and needs no replica-set transaction. Each
change reads one document, validates it and retries at most eight times. The
ledger has explicit reservation, history and serialized byte limits. There are no
collection scans, implicit infinite budgets, persisted-field repair or historical
fallbacks. Callers must bound the number of instance ledgers they load.

Occupancy reservations remain charged across monthly rollover. Period resources
settle into their original UTC calendar month. Actual consumption may exceed a
reservation and must still be recorded honestly; it then blocks later admission.
Expired or uncertain jobs retain their holds until explicit reconciliation. Unknown
model billing is not zero usage. Currency changes are refused.

Settlement requires an injected authority that confirms the managed work is
terminated or that a usage receipt is trustworthy. The arithmetic tests use an
explicit fixture, not evidence that a worker stopped. Successful settlement removes
a reservation once; repeating it releases no other hold. A feature must retain its
own durable job receipt/tombstone to prevent ID reuse from replaying a completed
effect. Do not expose this primitive as a complete keyed public command protocol.

The store never grants authority. Source identity, Control administration, local
policy changes and usage reads all require injected checks. Mutations check again
after awaited persistence/proof work before CAS. The runtime must enforce the same
allocation at physical worker dispatch and include host overhead, transient snapshot
storage and host-wide admission across instances. Per-instance arithmetic alone is
not a physical cluster capacity guarantee.
