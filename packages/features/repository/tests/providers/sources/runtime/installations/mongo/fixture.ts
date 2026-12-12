import { beforeAll, afterAll } from "bun:test";
import { MongoSourceInstallationStore } from "@bernouy/repository/sources/runtime/mongo";
import { contentMongo } from "../../../../../../../../../tests/integration/content/mongo";
import { installationFixture } from "../fixture";

export function nativeMongoFixture() {
    let mongo: Awaited<ReturnType<typeof contentMongo>>;
    beforeAll(async () => {
        mongo = await contentMongo();
    }, 30_000);
    afterAll(async () => {
        await mongo?.close();
    }, 30_000);
    return async () => {
        const f = await installationFixture();
        const db = mongo.client.db(`source_installations_${crypto.randomUUID()}`);
        const store = new MongoSourceInstallationStore(db, f.scope, f.catalogue, f.clock);
        await store.init();
        return { ...f, db, store, client: mongo.client };
    };
}
