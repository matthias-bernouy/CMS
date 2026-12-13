import { expect, test } from "bun:test";
import { authorityFixture } from "../../workspaces/authority.fixture";
import { agentGateway } from "../../../../src/runtime/instances/composition/execution/agent/gateway";

async function fixture() {
    const f = authorityFixture();
    f.version("2.2.0");
    f.context.invocation!.capabilityId = "runs.start";
    const contextJson = await f.authority.retain(f.context);
    let authorizations = 0;
    const events: ((type: string) => void)[] = [];
    const client = agentGateway({
        gateway: f.gateway,
        authority: f.authority,
        assertTask: async () => {
            authorizations++;
            await f.authority.current(contextJson);
        },
        contextJson,
        runId: "authority-counts",
        secret: async () => "server-only",
        signal: AbortSignal.timeout(10000),
        event: async (type) => {
            for (const listener of events) {
                listener(type);
            }
        },
    });
    return { ...f, client, events, authorizations: () => authorizations };
}

test("ordinary calls recheck authority per invocation and before dispatch without redundant catalogue checks", async () => {
    const f = await fixture();
    for (let i = 0; i < 4; i++) {
        expect(await f.client.bridge("call", ["example/tools", "read", { id: i }])).toEqual({ saved: true });
    }
    expect(f.authorizations()).toBe(8);
    expect(f.dispatches()).toBe(4);
    console.info(JSON.stringify({ operation: "four metadata queries", hostAuthorityChecks: f.authorizations() }));
    f.revoke();
    await expect(f.client.bridge("call", ["example/tools", "read", {}])).rejects.toThrow();
    expect(f.dispatches()).toBe(4);
    await f.client.close();
});

test("revocation while a scoped call is being prepared still prevents its dispatch", async () => {
    for (const stage of ["bridge-event", "descriptor"] as const) {
        const f = await fixture();
        if (stage === "bridge-event") {
            f.events.push((type) => {
                if (type === "sdk.request") {
                    f.changeRights();
                }
            });
        } else {
            const resolve = f.gateway.invoker.resolveContract.bind(f.gateway.invoker);
            f.gateway.invoker.resolveContract = async (input) => {
                const result = await resolve(input);
                f.changeRights();
                return result;
            };
        }
        await expect(f.client.bridge("call", ["example/tools", "write", {}])).rejects.toThrow();
        expect(f.dispatches()).toBe(0);
        await f.client.close();
    }
});

test("discovery does not borrow authority from an earlier successful call", async () => {
    const f = await fixture();
    await f.client.bridge("call", ["example/tools", "read", {}]);
    f.events.push((type) => {
        if (type === "sdk.request") {
            f.revoke();
        }
    });
    await expect(f.client.bridge("search", ["read", {}])).rejects.toThrow();
    expect(f.dispatches()).toBe(1);
    await f.client.close();
});
