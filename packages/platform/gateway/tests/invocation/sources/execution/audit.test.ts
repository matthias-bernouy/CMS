import { expect, test } from "bun:test";
import { executionFixture, command } from "./fixture";

test("native commands alias users before durable start and record exact Source scope and outcome", async () => {
    const f = await executionFixture(command);
    const actor = { kind: "administrator" as const, subjectId: "global-user-never-forwarded" };
    expect(await f.gateway().invoke({ ...f.invocation, actor })).toMatchObject({ kind: "success", output: true });
    expect(f.events.map(({ stage }) => stage)).toEqual(["started", "completed"]);
    expect(f.order.indexOf("identity")).toBeLessThan(f.order.indexOf("started"));
    expect(f.order.indexOf("started")).toBeLessThan(f.order.indexOf("dispatch"));
    expect(f.events[0]).toMatchObject({
        ...f.scope,
        actor,
        source: { sourceId: "example/notes" },
        requested: { sourceId: "example/notes" },
        owner: { sourceId: "example/notes" },
        installationId: "retained-installation",
        capabilityId: "notes.available",
    });
    expect(f.hooks.last!.actor).toEqual({ kind: "administrator", subjectId: "stable-authority-alias" });
});

test("missing audit, failed start or identity failure prevent all command dispatch", async () => {
    const f = await executionFixture(command);
    for (const overrides of [
        { commandAudit: undefined },
        {
            commandAudit: {
                append: async () => {
                    throw new Error("audit offline");
                },
            },
        },
        {
            identities: {
                getOrCreate: async () => {
                    throw new Error("identity offline");
                },
            },
        },
    ]) {
        await expect(
            f.gateway(overrides).invoke({
                ...f.invocation,
                actor: { kind: "administrator", subjectId: "global-user-never-forwarded" },
            }),
        ).rejects.toThrow();
        expect(f.effects()).toBe(0);
    }
    expect(f.events).toHaveLength(0);
});

test("pre-dispatch failures record rejection; uncertain dispatched commands expose their request ID", async () => {
    for (const dispatched of [false, true]) {
        const f = await executionFixture(command);
        f.hooks.send = async (value) => {
            if (dispatched) {
                await value.authorizeDispatch();
                value.onDispatch();
            }
            throw new Error("transport stopped");
        };
        try {
            await f.gateway().invoke(f.invocation);
            throw new Error("Expected refusal");
        } catch (error) {
            expect(error).toHaveProperty("code", dispatched ? "outcome_unknown" : "transport_failure");
            expect(error).toHaveProperty("requestId", f.events[0]!.requestId);
        }
        expect(f.events.map(({ stage }) => stage)).toEqual(["started", dispatched ? "outcome-unknown" : "rejected"]);
    }
});

test("a failed terminal audit or invalid output after dispatch stays unknown, with no automatic command replay", async () => {
    for (const invalidOutput of [false, true]) {
        const f = await executionFixture(command);
        f.hooks.send = async (value) => {
            await value.authorizeDispatch();
            value.onDispatch();
            return { output: invalidOutput ? "invalid" : true };
        };
        const gateway = invalidOutput
            ? f.gateway()
            : f.gateway({
                  commandAudit: {
                      append: async (event) => {
                          if (event.stage === "completed") {
                              throw new Error("audit lost");
                          }
                          f.events.push(event);
                      },
                  },
              });
        await expect(gateway.invoke(f.invocation)).rejects.toHaveProperty("code", "outcome_unknown");
        expect(f.events.map(({ stage }) => stage)).toEqual(["started", "outcome-unknown"]);
    }
});

test("keyed Source commands require their exact external key before audit or dispatch", async () => {
    const f = await executionFixture({ behavior: { ...command.behavior, idempotency: "keyed" } });
    await expect(f.gateway().invoke(f.invocation)).rejects.toHaveProperty("code", "invalid_input");
    expect(f.events).toHaveLength(0);
    expect(f.effects()).toBe(0);
    expect(await f.gateway().invoke({ ...f.invocation, idempotencyKey: "durable-request-key" })).toMatchObject({
        kind: "success",
        output: true,
    });
    expect(f.hooks.last!.idempotencyKey).toBe("durable-request-key");
    expect(f.events.map(({ stage }) => stage)).toEqual(["started", "completed"]);
});
