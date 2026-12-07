import { expect, test } from "bun:test";
import { UlviaClient } from "@bernouy/ulvia-client";
import { clientFixture } from "./fixture";
test("call reuses only credential-scoped plans while each invocation checks live authority", async () => {
    const f = await clientFixture();
    let metadata = 0;
    let token = f.owner.token;
    const client = new UlviaClient({
        origin: f.origin,
        token: () => token,
        fetch: ((url, init) => {
            if (String(url).includes("/.cms/client/")) {
                metadata++;
            }
            return fetch(url, init);
        }) as typeof fetch,
    });
    try {
        await Promise.all(
            Array.from({ length: 8 }, (_, i) => client.call("ulvia/catalog", "item.list", { term: String(i) })),
        );
        expect(metadata).toBe(1);
        expect(f.calls()).toBe(8);
        await client.describe("ulvia/catalog", "item.list");
        expect(metadata).toBe(2);
        client.clearSchemaCache();
        await client.call("ulvia/catalog", "item.list");
        expect(metadata).toBe(3);
        const other = await f.pats.create({ sub: "administrator", name: "Replacement" });
        token = other.token;
        await client.call("ulvia/catalog", "item.list");
        expect(metadata).toBe(4);
        f.demote();
        await expect(client.call("ulvia/catalog", "item.list")).rejects.toMatchObject({ status: 403 });
        expect(f.calls()).toBe(10);
        await expect(client.call("ulvia/catalog", "item.list")).rejects.toMatchObject({ status: 403 });
        expect(metadata).toBe(5);
        await f.pats.revoke("administrator", other.pat.id);
        await expect(client.call("ulvia/catalog", "item.list")).rejects.toMatchObject({ status: 401 });
        expect(f.calls()).toBe(10);
    } finally {
        f.close();
    }
});
