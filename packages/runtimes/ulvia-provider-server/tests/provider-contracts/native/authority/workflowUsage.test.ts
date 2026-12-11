import { expect, test } from "bun:test";
import type { Db } from "mongodb";
import { workflowUsage } from "../../../../src/runtime/recovery/workflows/usage";

function database(rows: Record<string, Record<string, unknown>[]>) {
    const calls: { collection: string; filter: unknown; options: unknown }[] = [];
    const closed: string[] = [];
    class Cursor {
        constructor(private readonly name: string) {}
        sort() {
            return this;
        }
        limit() {
            return this;
        }
        batchSize() {
            return this;
        }
        async close() {
            closed.push(this.name);
        }
        async *[Symbol.asyncIterator]() {
            for (const row of rows[this.name] ?? []) {
                yield row;
            }
        }
    }
    const db = {
        collection: (collection: string) => ({
            find: (filter: unknown, options: unknown) => {
                calls.push({ collection, filter, options });
                return new Cursor(collection);
            },
        }),
    } as unknown as Db;
    return { db, calls, closed };
}
const target = { contractId: "example/forms", capabilityId: "submit", version: "1.0.0" };
const digest = `sha256:${"a".repeat(64)}`;

test("published plans, interrupted publications, retained runs and event sources contribute usage", async () => {
    const f = database({
        workflow_plans: [{ _id: "plan:1", targets: [target], eventDefinitions: [{ id: "event:one", digest }] }],
        workflow_definitions: [{ _id: "publishing", targets: [target] }],
        workflow_runs: [{ _id: "run:1", targets: [{ ...target, contractId: "example/email" }] }],
        event_definitions: [{ _id: "event:one", digest, owner: { namespace: "example/events" } }],
    });
    const evidence = await workflowUsage(f.db);
    expect(evidence.complete).toBe(true);
    expect(evidence.requirements.map(({ contractId }) => contractId)).toEqual([
        "example/forms",
        "example/forms",
        "example/email",
    ]);
    expect(evidence.contracts).toContainEqual({ contractId: "example/events", location: "workflow:event:event:one" });
    expect(evidence.contracts).toContainEqual({
        contractId: "ulvia/cms.workflows",
        location: "workflows:retained-execution",
    });
    expect(f.calls).toHaveLength(4);
    expect(f.closed).toEqual(f.calls.map(({ collection }) => collection));
    expect(f.calls[1]!.options).toMatchObject({ projection: { targets: "$publication.targets" } });
    expect(f.calls[2]!.filter).toMatchObject({ status: { $in: expect.arrayContaining(["failed"]) } });
    expect(JSON.stringify(f.calls)).not.toContain("definitionRef");
});

test("corrupt or oversized workflow inventories fail closed and release their cursor", async () => {
    for (const records of [
        [{ _id: "corrupt" }],
        Array.from({ length: 10001 }, (_, index) => ({ _id: `plan:${index}`, targets: [] })),
    ]) {
        const f = database({ workflow_plans: records });
        expect(await workflowUsage(f.db)).toMatchObject({
            complete: false,
            requirements: [],
            unknown: [expect.stringContaining("unavailable")],
        });
        expect(f.closed).toEqual(["workflow_plans"]);
    }
});

test("missing event evidence blocks removal rather than treating the source as unused", async () => {
    const f = database({
        workflow_plans: [{ _id: "plan", targets: [], eventDefinitions: [{ id: "missing", digest }] }],
    });
    expect((await workflowUsage(f.db)).complete).toBe(false);
    expect(f.closed).toContain("event_definitions");
});

test("conflicting retained event digests refuse without trusting whichever reference was scanned last", async () => {
    const f = database({
        workflow_plans: [{ _id: "plan", targets: [], eventDefinitions: [{ id: "event", digest }] }],
        workflow_runs: [
            { _id: "failed-run", targets: [], eventDefinitions: [{ id: "event", digest: `sha256:${"b".repeat(64)}` }] },
        ],
    });
    expect((await workflowUsage(f.db)).complete).toBe(false);
    expect(f.calls.map(({ collection }) => collection)).toEqual([
        "workflow_plans",
        "workflow_definitions",
        "workflow_runs",
    ]);
    expect(f.closed).toEqual(f.calls.map(({ collection }) => collection));
});

test("event lookup order does not change the reviewed usage revision", async () => {
    const events = ["one", "two"].map((_id) => ({ _id, digest, owner: { namespace: "example/events" } }));
    const records = {
        workflow_plans: [
            { _id: "plan", targets: [], eventDefinitions: events.map(({ _id: id, digest }) => ({ id, digest })) },
        ],
    };
    const first = await workflowUsage(database({ ...records, event_definitions: events }).db);
    const second = await workflowUsage(database({ ...records, event_definitions: [...events].reverse() }).db);
    expect(first.complete).toBe(true);
    expect(second.complete).toBe(true);
    expect(first.revision).toBe(second.revision);
});
