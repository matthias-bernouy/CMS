import { expect, test } from "bun:test";
import { SourceMachineWindowExhausted } from "../../../../src/runtime/gateway/native/sources/authority/budget";
import { GatewayDispatchRejected } from "@bernouy/cms-gateway";
import { createHash } from "node:crypto";
import { authorityFixture } from "../../workspaces/authority.fixture";
import { agentGateway } from "../../../../src/runtime/instances/composition/execution/agent/gateway";
test("backpressure refreshes delegation but preserves the command key and exact binary body", async () => {
    const f = authorityFixture();
    f.version("2.0.0");
    f.context.invocation!.capabilityId = "runs.start";
    const original = f.gateway.invoker.invoke.bind(f.gateway.invoker);
    const keys: unknown[] = [],
        tickets: unknown[] = [];
    let issued = 0,
        closed = 0;
    f.gateway.delegations.issue = async () =>
        ({ ticket: `fresh-${++issued}` }) as Awaited<ReturnType<typeof f.gateway.delegations.issue>>;
    f.gateway.delegations.close = async () => {
        closed++;
    };
    const bytes = Buffer.from("exact private file bytes");
    f.gateway.invoker.invoke = async (input) => {
        if (input.contractId !== "example/tools") {
            return original(input);
        }
        expect(input.expectedTarget).toMatchObject({
            installationId: "tools-installation",
            requested: { version: "1.0.0" },
        });
        keys.push(input.idempotencyKey);
        tickets.push(input.delegationTicket);
        expect(Buffer.from(await new Response(input.binaryBody!.stream).arrayBuffer())).toEqual(bytes);
        if (keys.length === 1) {
            throw new SourceMachineWindowExhausted();
        }
        return { kind: "success", output: { saved: true } };
    };
    const contextJson = await f.authority.retain(f.context);
    const client = agentGateway({
        gateway: f.gateway,
        authority: f.authority,
        assertTask: () => f.authority.current(contextJson),
        contextJson,
        runId: "backpressure",

        signal: AbortSignal.timeout(10000),
        event: async () => {},
    });
    const rpc = (binary: unknown) =>
        client.bridge("call", ["example/tools", "write", {}, { binary, idempotencyKey: "one-image" }]);
    const transfer = (await rpc({
        action: "begin",
        size: bytes.length,
        contentType: "image/png",
        digest: `sha256:${createHash("sha256").update(bytes).digest("hex")}`,
    })) as { id: string };
    await rpc({ action: "write", id: transfer.id, offset: 0, base64: bytes.toString("base64") });
    expect(await rpc({ action: "commit", id: transfer.id })).toEqual({ saved: true });
    expect(keys).toHaveLength(2);
    expect(keys[0]).toBeDefined();
    expect(keys[0]).toBe(keys[1]);
    expect(tickets).toEqual(["fresh-1", "fresh-2"]);
    expect(closed).toBe(2);
    await client.close();
});

test("authority backpressure waits and rechecks revocation before any business dispatch", async () => {
    const f = authorityFixture();
    f.version("2.0.0");
    f.context.invocation!.capabilityId = "runs.start";
    const contextJson = await f.authority.retain(f.context);
    let checks = 0;
    const client = agentGateway({
        gateway: f.gateway,
        authority: f.authority,
        contextJson,
        runId: "authority-backpressure",

        signal: AbortSignal.timeout(10000),
        event: async () => {},
        assertTask: async () => {
            if (++checks === 1) {
                f.revoke();
                throw new GatewayDispatchRejected("rate_limited");
            }
            return f.authority.current(contextJson);
        },
    });
    await expect(client.bridge("call", ["example/tools", "write", {}])).rejects.toThrow();
    expect(checks).toBe(2);
    expect(f.dispatches()).toBe(0);
    await client.close();
});
