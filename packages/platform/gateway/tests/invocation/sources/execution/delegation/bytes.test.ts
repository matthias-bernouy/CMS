import { expect, test } from "bun:test";
import { sourceFixture } from "../../../../../../sources/tests/fixture";
import { delegatedExecutionFixture } from "./fixture";

test("an unknown binary input reserves its admitted upper bound before any delegated command dispatch", async () => {
    const base = (await sourceFixture()).capabilities[0]!;
    const command = {
        ...base,
        behavior: { effect: "command", execution: "sync", sensitive: true, idempotency: "natural" },
        bindings: base.bindings.map((binding) => ({ ...binding, method: "POST" })),
    };
    const target = {
        ...command,
        input: {
            type: "object",
            properties: { bytes: { type: "binary", maxBytes: 8 * 1024 * 1024 } },
            required: ["bytes"],
        },
        bindings: command.bindings.map((binding) => ({ ...binding, input: { body: { binaryProperty: "bytes" } } })),
    };
    const f = await delegatedExecutionFixture(
        {
            capabilities: [command],
            delegation: {
                sources: ["*"],
                allow: [{ sourceId: "example/target", capabilityId: "notes.available", effect: "command" }],
            },
        },
        { capabilities: [target] },
    );
    const lease = (await f.authority.issue(f.issue))!;
    let cancelled = false;
    const body = new ReadableStream<Uint8Array>({
        cancel() {
            cancelled = true;
            return new Promise<void>(() => {});
        },
    });
    await expect(
        f.gateway.invoke({
            ...f.scope,
            sourceId: "example/target",
            capabilityId: "notes.available",
            actor: { kind: "source", ...f.call(lease.ticket).origin },
            delegationTicket: lease.ticket,
            input: {},
            binaryBody: { stream: body },
        }),
    ).rejects.toHaveProperty("code", "not_authorized");
    expect(f.effects()).toBe(0);
    expect(f.counts.consume).toBe(0);
    expect(cancelled).toBe(true);
    expect(body.locked).toBe(false);
    expect(f.events.map(({ stage }) => stage)).toEqual(["started", "rejected"]);
    await f.authority.close({ ...f.scope, ticket: lease.ticket, requestId: f.issue.requestId });
});
