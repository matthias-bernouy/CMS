import { expect, test } from "bun:test";
import { SourceDelegationAuthority } from "cms-gateway/access/sources/core/authority";
import type { SourceDelegationRecord } from "cms-gateway/access/sources/interfaces/delegation";
import { sourceFixture } from "../../../../sources/tests/fixture";
import { authorityFixture } from "./authority.fixture";

test("wildcard delegation never escalates a query root into a command", async () => {
    const f = await authorityFixture({
        delegation: { sources: ["*"], allow: [{ sourceId: "*", capabilityId: "*", effect: "*" }] },
    });
    const base = (await sourceFixture()).capabilities[0]!;
    await f.add("example/command", {
        capabilities: [
            {
                ...base,
                behavior: { effect: "command", execution: "sync", sensitive: false, idempotency: "natural" },
                bindings: base.bindings.map((binding) => ({ ...binding, method: "POST" })),
            },
        ],
    });
    await f.review();
    const root = (await f.resolver.resolve(f.scope, "example/notes"))!;
    const lease = (await f.authority.issue({ ...f.issue, route: root }))!;
    await expect(
        f.authority.authorize({ ...f.call(lease.ticket), sourceId: "example/command" }),
    ).rejects.toHaveProperty("code", "not_authorized");
    expect(f.counts.consume).toBe(0);
});

test("explicit sensitivity restrictions are distinct from an omitted selector", async () => {
    for (const sensitive of [undefined, false]) {
        const f = await authorityFixture({
            delegation: {
                sources: ["*"],
                allow: [
                    {
                        sourceId: "*",
                        capabilityId: "*",
                        effect: "query",
                        ...(sensitive === undefined ? {} : { sensitive }),
                    },
                ],
            },
        });
        const base = (await sourceFixture()).capabilities[0]!;
        await f.add("example/sensitive", {
            capabilities: [{ ...base, behavior: { ...base.behavior, sensitive: true } }],
        });
        await f.review();
        const root = (await f.resolver.resolve(f.scope, "example/notes"))!;
        const lease = (await f.authority.issue({ ...f.issue, route: root }))!;
        const pending = f.authority.authorize({ ...f.call(lease.ticket), sourceId: "example/sensitive" });
        if (sensitive === false) {
            await expect(pending).rejects.toHaveProperty("code", "not_authorized");
        } else {
            await (await pending).consume(1);
        }
        expect(f.counts.consume).toBe(sensitive === false ? 0 : 1);
    }
});

test("a failed final issue inspection closes its undisclosed root", async () => {
    const f = await authorityFixture();
    let created: SourceDelegationRecord | undefined;
    const authority = new SourceDelegationAuthority({
        ...f.options,
        store: {
            ...f.options.store,
            create: async (record, now) => {
                created = record;
                const result = await f.options.store.create(record, now);
                f.state.actor = { kind: "administrator", subjectId: "global-user", authorizationRevision: 4 };
                return result;
            },
        },
    });
    await expect(authority.issue(f.issue)).rejects.toHaveProperty("code", "not_authorized");
    expect(created).toBeDefined();
    expect(await f.store.get({ ...f.scope, hash: created!.hash }, f.state.now)).toBeNull();
    expect(f.counts.close).toBe(1);
});
