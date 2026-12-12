import { beforeAll, afterAll, describe, test } from "bun:test";
import { InMemorySourceDelegationStore } from "@bernouy/cms-gateway/source/delegation";
import { MongoSourceDelegationStore } from "@bernouy/cms-gateway/source/delegation/mongo";
import { contentMongo } from "../../../content/mongo";
import { delegatedHttpJourney } from "./http.fixture";

test("two independent Source receivers delegate over signed HTTP with distinct aliases and no legacy manifests", async () => {
    await delegatedHttpJourney(async (scope) => new InMemorySourceDelegationStore(scope));
});

describe.skipIf(process.env.ULVIA_RUN_SOURCES_MIGRATION_MONGO !== "1")(
    "native delegated HTTP with a durable Mongo ledger",
    () => {
        let mongo: Awaited<ReturnType<typeof contentMongo>>;
        beforeAll(async () => {
            mongo = await contentMongo();
        }, 30_000);
        afterAll(async () => {
            await mongo?.close();
        }, 30_000);
        test("actual native Gateway and SDK delegation persists authority and closes its Mongo root", async () => {
            const db = mongo.client.db(`delegate_http_${crypto.randomUUID()}`);
            try {
                await delegatedHttpJourney(async (scope) => {
                    const ledger = new MongoSourceDelegationStore(db, scope);
                    await ledger.init();
                    return ledger;
                });
            } finally {
                await db.dropDatabase();
            }
        });
    },
);
