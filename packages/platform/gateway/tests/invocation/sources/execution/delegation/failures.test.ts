import { expect, test } from "bun:test";
import { SourceCapabilityGateway } from "@bernouy/cms-gateway/source";
import { sourceDelegationHash } from "@bernouy/cms-gateway/source/delegation";
import { sourceDelegationCloser } from "cms-gateway/invocation/sources/core/delegation/lifetime";
import { delegatedExecutionFixture } from "./fixture";
import { sourceFixture } from "../../../../../../sources/tests/fixture";

test("an undispatched command whose durable audit start fails closes its issued delegation root", async () => {
    const base = (await sourceFixture()).capabilities[0]!;
    const capability = {
        ...base,
        behavior: { effect: "command", execution: "sync", sensitive: true, idempotency: "natural" },
        bindings: base.bindings.map((binding) => ({ ...binding, method: "POST" })),
    };
    const f = await delegatedExecutionFixture({ capabilities: [capability] });
    let ticket = "";
    const gateway = new SourceCapabilityGateway({
        ...f.options,
        delegations: {
            issue: async (value) => {
                const lease = await f.authority.issue(value);
                ticket = lease!.ticket;
                return lease;
            },
            authorize: f.authority.authorize.bind(f.authority),
            close: f.authority.close.bind(f.authority),
        },
        commandAudit: {
            append: async () => {
                throw new Error("audit offline");
            },
        },
    });
    await expect(gateway.invoke(f.invocation)).rejects.toHaveProperty("code", "transport_failure");
    expect(ticket).toHaveLength(43);
    expect(f.effects()).toBe(0);
    expect(await f.store.get({ ...f.scope, hash: sourceDelegationHash(ticket) }, f.state.now)).toBeNull();
    expect(f.counts.close).toBe(1);
});

test("root cleanup is idempotent and bounded when a host ledger cannot complete closure", async () => {
    const f = await delegatedExecutionFixture();
    let closes = 0;
    const close = sourceDelegationCloser(
        {
            ...f.options,
            delegations: {
                issue: f.authority.issue.bind(f.authority),
                authorize: f.authority.authorize.bind(f.authority),
                close: async () => {
                    closes++;
                    return new Promise<void>(() => {});
                },
            },
        },
        {
            ticket: Buffer.alloc(32).toString("base64url"),
            expiresAt: f.state.now + 15_000,
            assertCurrent: async () => {},
        },
        crypto.randomUUID(),
    );
    const started = performance.now();
    await Promise.all([close(), close()]);
    expect(performance.now() - started).toBeLessThan(2000);
    expect(closes).toBe(1);
});
