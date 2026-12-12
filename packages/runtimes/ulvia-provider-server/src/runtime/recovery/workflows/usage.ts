import type { Db } from "mongodb";
import { z } from "@bernouy/ulvia-sdk";
import { catalogueRevision, isResourceId } from "@bernouy/ulvia-sources/language/protocol";
import type { CapabilityUsageEvidence } from "@bernouy/repository/providers/selections";

const identifier = z.string().min(1).max(193).refine(isResourceId);
const recordSchema = z.object({
    _id: z.string().min(1).max(256),
    targets: z
        .array(
            z.object({
                contractId: identifier,
                capabilityId: z.string().min(1).max(96),
                version: z.string().min(1).max(64),
            }),
        )
        .max(256),
    eventDefinitions: z
        .array(z.object({ id: z.string().min(1).max(256), digest: z.string().min(71).max(71) }))
        .max(256)
        .optional(),
});

/** Project retained executable metadata only; never decrypt workflow literals or run values. */
export async function workflowUsage(db: Db): Promise<CapabilityUsageEvidence> {
    try {
        return await readUsage(db);
    } catch {
        return {
            complete: false,
            revision: "workflows:unavailable",
            requirements: [],
            unknown: ["Authoritative workflow usage is unavailable or exceeds its bounds"],
        };
    }
}
async function readUsage(db: Db): Promise<CapabilityUsageEvidence> {
    const records: z.output<typeof recordSchema>[] = [];
    let bytes = 0;
    for (const [name, filter] of [
        ["workflow_plans", { retired: false }],
        ["workflow_definitions", { "publication.revision": { $exists: true } }],
        [
            "workflow_runs",
            { status: { $in: ["queued", "running", "waiting", "failed", "suspended", "outcomeUnknown"] } },
        ],
    ] as const) {
        const cursor = db
            .collection<{ _id: string }>(name)
            .find(filter, {
                projection:
                    name === "workflow_definitions"
                        ? { _id: 1, targets: "$publication.targets", eventDefinitions: "$publication.eventDefinitions" }
                        : { _id: 1, targets: 1, eventDefinitions: 1 },
                maxTimeMS: 2000,
            })
            .sort({ _id: 1 })
            .limit(10001)
            .batchSize(50);
        try {
            for await (const row of cursor) {
                bytes += JSON.stringify(row).length * 2;
                if (records.length >= 10000 || bytes > 16 * 1024 * 1024) {
                    throw new Error("Workflow usage limit exceeded");
                }
                records.push(recordSchema.parse(row));
            }
        } finally {
            await cursor.close();
        }
    }
    const definitions = new Map<string, { id: string; digest: string }>();
    for (const record of records) {
        for (const reference of record.eventDefinitions ?? []) {
            const previous = definitions.get(reference.id);
            if (previous && previous.digest !== reference.digest) {
                throw new Error("Conflicting workflow event references");
            }
            definitions.set(reference.id, reference);
            if (definitions.size > 10000) {
                throw new Error("Workflow event usage limit exceeded");
            }
        }
    }
    const contracts: { contractId: string; location: string }[] = records.length
        ? [{ contractId: "ulvia/cms.workflows", location: "workflows:retained-execution" }]
        : [];
    const entries = [...definitions.values()];
    for (let offset = 0; offset < entries.length; offset += 256) {
        const batch = entries.slice(offset, offset + 256);
        const cursor = db
            .collection<{ _id: string }>("event_definitions")
            .find(
                { _id: { $in: batch.map(({ id }) => id) } },
                {
                    projection: { _id: 1, digest: 1, "owner.namespace": 1 },
                    maxTimeMS: 2000,
                },
            )
            .batchSize(50);
        const found = new Set<string>();
        try {
            for await (const row of cursor) {
                const definition = z
                    .object({ _id: z.string(), digest: z.string(), owner: z.object({ namespace: identifier }) })
                    .parse(row);
                if (definition.digest !== definitions.get(definition._id)?.digest) {
                    throw new Error("Workflow event definition mismatch");
                }
                found.add(definition._id);
                contracts.push({
                    contractId: definition.owner.namespace,
                    location: `workflow:event:${definition._id}`,
                });
            }
        } finally {
            await cursor.close();
        }
        if (found.size !== batch.length) {
            throw new Error("Workflow event definition is missing");
        }
    }
    const requirements = records.flatMap((record) =>
        record.targets.map((target) => ({
            contractId: target.contractId,
            capabilityId: target.capabilityId,
            location: `workflow:${record._id}/${target.capabilityId}`,
        })),
    );
    if (requirements.length > 100000) {
        throw new Error("Workflow capability usage limit exceeded");
    }
    contracts.sort((left, right) => left.location.localeCompare(right.location));
    return {
        complete: true,
        revision: await catalogueRevision({ records, contracts }),
        requirements,
        contracts,
        unknown: [],
    };
}
