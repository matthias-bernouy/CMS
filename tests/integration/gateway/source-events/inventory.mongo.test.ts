import { expect, test } from "bun:test";
import { contentMongo } from "../../content/mongo";
import { fixture } from "../../../../packages/features/events/tests/support/fixture";
import { routingFixture } from "../../../../packages/platform/gateway/tests/invocation/sources/fixture";
import { nativeEventInventory } from "../../../../packages/runtimes/ulvia-provider-server/src/runtime/recovery/events/native/inventory";

const integration = process.env.ULVIA_RUN_SOURCES_MIGRATION_MONGO === "1" ? test : test.skip;
integration(
    "native declaration inventory resumes bounded pages, does not starve healthy Sources and retries recovered observations under the same head",
    async () => {
        const mongo = await contentMongo();
        try {
            const f = await routingFixture();
            const event = (id: string) => ({ id, sensitive: false, schema: { type: "boolean" } });
            await f.add("test/a", { events: [event("a.changed")] });
            await f.add("test/z", { events: [event("z.changed")] });
            await f.review();
            const db = mongo.client.db(`source_event_inventory_${crypto.randomUUID().slice(0, 8)}`);
            const domain = await fixture(db, {}, {}, f.scope.siteId);
            // Both metadata and readiness come from the actual admitted native graph; the store is the real Events adapter.
            domain.services.authority.metadata = async (owner) => {
                const api = (await f.resolver.describe(f.scope, owner.namespace))!;
                return { version: api.requested.version, capabilities: api.capabilities, events: api.events };
            };
            domain.services.authority.assertSource = async (definition) => {
                await f.resolver.resolve(f.scope, definition.owner.namespace);
            };
            const inventory = nativeEventInventory(
                {
                    scope: f.scope,
                    routes: f.resolver,
                    selections: { current: async () => f.head(), get: async () => f.state() },
                },
                () => domain.services,
            );
            f.replaceRow("test/a", (row) => ({ ...row, installation: { ...row.installation, status: "disabled" } }));
            await inventory(1);
            expect(await db.collection("event_definitions").countDocuments()).toBe(0);
            await inventory(1);
            expect(await db.collection("event_definitions").findOne({ eventType: "z.changed" })).not.toBeNull();
            expect(await db.collection("event_definitions").countDocuments()).toBe(1);
            await inventory(1);
            const unchanged = f.head();
            f.replaceRow("test/a", (row) => ({ ...row, installation: { ...row.installation, status: "enabled" } }));
            await inventory(1);
            expect(f.head()).toEqual(unchanged);
            expect(await db.collection("event_definitions").findOne({ eventType: "a.changed" })).not.toBeNull();
            expect(await db.collection("event_definitions").countDocuments()).toBe(2);
            f.reset();
            await expect(inventory(0)).rejects.toThrow("1..100");
            await expect(inventory(101)).rejects.toThrow("1..100");
            expect(f.calls).toEqual({ metadata: 0, selections: 0, source: 0, installation: 0, authority: 0 });
        } finally {
            await mongo.close();
        }
    },
    30_000,
);
