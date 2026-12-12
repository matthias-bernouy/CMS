import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { MongoSourceCatalogue } from "@bernouy/repository/sources/mongo";
import { admitSourceRelease, SOURCE_FIXTURE_LIMITS } from "@bernouy/ulvia-sources";
import { sourceGraphFixture } from "../../../../../../platform/sources/tests/graphFixture";
import { sourceFixture, emptyReader } from "../../../../../../platform/sources/tests/fixture";
import { contentMongo } from "../../../../../../../tests/integration/content/mongo";

describe.skipIf(process.env.ULVIA_RUN_SOURCES_MIGRATION_MONGO !== "1")("native Source Mongo metadata", () => {
    let mongo: Awaited<ReturnType<typeof contentMongo>>;
    beforeAll(async () => {
        mongo = await contentMongo();
    }, 30_000);
    afterAll(async () => {
        await mongo?.close();
    }, 30_000);

    test("pages share exact ancestors, retain cursor fences and never hydrate assets", async () => {
        const db = mongo.client.db(`source_graph_${crypto.randomUUID()}`);
        const graph = await sourceGraphFixture();
        const writer = new MongoSourceCatalogue(db);
        await writer.init();
        for (const source of graph.sources) {
            await writer.publish(source);
        }
        const commands: string[] = [];
        const listener = (event: { commandName: string; command: Record<string, unknown> }) => {
            if (event.commandName === "find" && event.command.$db === db.databaseName) {
                commands.push(String(event.command.find));
            }
        };
        mongo.client.on("commandStarted", listener);
        try {
            const reader = new MongoSourceCatalogue(db);
            expect((await reader.page({ limit: 100 })).items).toHaveLength(3);
            expect(commands.filter((name) => name === "cms_source_heads")).toHaveLength(3);
            expect(commands.filter((name) => name === "cms_source_artifacts")).toHaveLength(3);
            expect(commands).not.toContain("cms_source_assets");
            commands.length = 0;
            expect((await reader.page({ limit: 100 })).items).toHaveLength(3);
            expect(commands).toEqual(Array(3).fill("cms_source_heads"));
            const first = await reader.page({ limit: 1 });
            const rest = await reader.page({ limit: 100, after: first.nextCursor });
            expect(rest.items).toHaveLength(2);
            expect(rest.items.some((source) => source.digest === first.items[0]!.digest)).toBe(false);
            const other = new MongoSourceCatalogue(mongo.client.db(`empty_${crypto.randomUUID()}`));
            expect(await other.get(graph.leaf.release.sourceId, graph.leaf.release.version)).toBeNull();
        } finally {
            mongo.client.off("commandStarted", listener);
            await db.dropDatabase();
        }
    });

    test("page metadata budget refuses before loading the remaining inventory", async () => {
        const db = mongo.client.db(`source_budget_${crypto.randomUUID()}`);
        const input = await sourceFixture();
        const artifacts = [];
        const pins = [];
        for (let index = 0; index < 70; index++) {
            const source = await admitSourceRelease(
                {
                    ...input,
                    version: `1.0.${index}`,
                    capabilities: input.capabilities.map((cap) => ({
                        ...cap,
                        output: {
                            type: "string",
                            maxLength: 4096,
                            enum: Array.from({ length: 128 }, (_, value) => `${value}${"x".repeat(4090)}`),
                        },
                    })),
                },
                emptyReader,
            );
            artifacts.push({
                _id: source.digest,
                canonicalJson: source.canonicalJson,
                sourceId: source.release.sourceId,
                version: source.release.version,
            });
            pins.push({
                key: `${source.release.sourceId}\0${source.release.version}`,
                sourceId: source.release.sourceId,
                version: source.release.version,
                digest: source.digest,
            });
        }
        await db.collection("cms_source_artifacts").insertMany(artifacts);
        await db.collection("cms_source_heads").insertOne({ _id: input.sourceId, revision: 1, pins });
        let reads = 0;
        const listener = (event: { commandName: string; command: Record<string, unknown> }) => {
            if (
                event.commandName === "find" &&
                event.command.find === "cms_source_artifacts" &&
                event.command.$db === db.databaseName
            ) {
                reads++;
            }
        };
        mongo.client.on("commandStarted", listener);
        try {
            await expect(new MongoSourceCatalogue(db).page({ limit: 100 })).rejects.toThrow("32 MiB");
            expect(reads).toBeLessThan(70);
            expect(await db.collection("cms_source_artifacts").countDocuments()).toBe(70);
            expect(await db.collection("cms_source_heads").countDocuments()).toBe(1);
        } finally {
            mongo.client.off("commandStarted", listener);
            await db.dropDatabase();
        }
    }, 30_000);

    test("the maximum Source fixture roundtrips without exceeding one BSON document", async () => {
        const db = mongo.client.db(`source_fixture_${crypto.randomUUID()}`);
        try {
            const input = await sourceFixture();
            const bytes = new Uint8Array(SOURCE_FIXTURE_LIMITS.assetBytes);
            const digest = `sha256:${new Bun.CryptoHasher("sha256").update(bytes).digest("hex")}`;
            const source = await admitSourceRelease(
                {
                    ...input,
                    fixtureAssets: [
                        {
                            id: "sample.bin",
                            byteLength: bytes.byteLength,
                            digest,
                            mediaType: "application/octet-stream",
                        },
                    ],
                    capabilities: input.capabilities.map((cap) => ({
                        ...cap,
                        output: { type: "binary", maxBytes: bytes.byteLength },
                        mocks: [
                            {
                                id: "sample",
                                input: {},
                                outcome: { kind: "success", output: { assetId: "sample.bin" } },
                            },
                        ],
                        bindings: cap.bindings.map((binding) => ({
                            ...binding,
                            response: { ...binding.response, contentTypes: ["application/octet-stream"] },
                        })),
                    })),
                },
                emptyReader,
                [{ id: "sample.bin", bytes }],
            );
            const catalogue = new MongoSourceCatalogue(db);
            await catalogue.init();
            await catalogue.publish(source);
            expect((await catalogue.readAsset(source.digest, "sample.bin"))?.size).toBe(bytes.byteLength);
            expect(await catalogue.readAsset(source.digest, "unknown.bin")).toBeNull();
        } finally {
            await db.dropDatabase();
        }
    }, 30_000);
});
