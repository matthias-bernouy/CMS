import { expect, test } from "bun:test";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { connectedClient } from "../src/connectionClient";
import { saveConnection, forgetConnection } from "../src/config";
import { clientFixture } from "../../../../tests/integration/client-sdk/fixture";
test("new clients reuse disk schemas, fence catalogue changes and retain fresh authorization", async () => {
    const f = await clientFixture();
    const directory = await mkdtemp(join(tmpdir(), "ulvia-connected-cache-"));
    let descriptions = 0;
    let catalogues = 0;
    let changed = false;
    const transport: typeof fetch = async (input, options) => {
        const url = new URL(String(input));
        if (url.pathname.endsWith("/capabilities") && url.searchParams.has("capabilityId")) {
            descriptions++;
        }
        const response = await fetch(input, options);
        if (url.pathname.endsWith("/contracts")) {
            catalogues++;
            if (response.ok && changed) {
                const body = await response.json();
                return Response.json({ ...body, catalogueDigest: `sha256:${"f".repeat(64)}` });
            }
        }
        return response;
    };
    try {
        await saveConnection(directory, f.origin, f.owner.token);
        for (let i = 0; i < 2; i++) {
            const client = await connectedClient(directory, transport, true);
            expect(await client.call("ulvia/catalog", "item.list", { term: "test" })).toEqual({ items: ["test"] });
        }
        expect(descriptions).toBe(1);
        expect(catalogues).toBe(2);
        expect(await readFile(join(directory, "schemas.json"), "utf8")).not.toContain(f.owner.token);
        changed = true;
        const current = await connectedClient(directory, transport, true);
        await current.call("ulvia/catalog", "item.list", { term: "changed" });
        expect(descriptions).toBe(2);
        f.demote();
        await expect(current.call("ulvia/catalog", "item.list", {})).rejects.toMatchObject({ status: 403 });
        await expect(connectedClient(directory, transport, true)).rejects.toMatchObject({ status: 403 });
        expect(f.calls()).toBe(3);
        await forgetConnection(directory);
        await expect(readFile(join(directory, "schemas.json"))).rejects.toThrow();
    } finally {
        f.close();
        await rm(directory, { recursive: true, force: true });
    }
});
