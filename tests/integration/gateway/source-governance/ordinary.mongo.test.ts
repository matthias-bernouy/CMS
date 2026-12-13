import { expect, test } from "bun:test";
import { MongoAdministratorGrantStore } from "@bernouy/cms-gateway/access/mongo";
import { contentMongo } from "../../content/mongo";
import { ordinarySourceHostFixture } from "../source-host/fixture";
import { instanceDatabaseName } from "../../../../packages/runtimes/ulvia-provider-server/src/runtime/stores/storageRoots";

const integration = process.env.ULVIA_RUN_SOURCES_MIGRATION_MONGO === "1" ? test : test.skip;
integration(
    "ordinary native Access administers live grants and retains them across reopening without predecessor selection reads",
    async () => {
        const mongo = await contentMongo();
        let closeFixture: (() => Promise<void>) | undefined;
        try {
            const f = await ordinarySourceHostFixture(mongo.url);
            closeFixture = f.close;
            const db = f.client.db(instanceDatabaseName(f.instance.storageKey));
            const grants = new MongoAdministratorGrantStore(db);
            const [administrator] = await grants.list();
            const scope = { instanceId: f.instance.id, siteId: "default" };
            const actor = { kind: "administrator" as const, subjectId: administrator! };
            let lease = await f.nativeHost().sourceGateway(f.instance);
            const invoke = (capabilityId: string, input: unknown, anonymous = false) =>
                lease.resource.invoker.invoke({
                    ...scope,
                    sourceId: "ulvia/cms.access",
                    capabilityId,
                    input,
                    actor: anonymous ? { kind: "anonymous" } : actor,
                });
            const old = db.collection("cms_contract_selections");
            const previous = await old.findOne({ _id: "default" } as never);
            let member = "";
            try {
                await old.deleteOne({ _id: "default" } as never);
                expect(
                    await lease.resource.invoker.invoke({
                        ...scope,
                        sourceId: "ulvia/cms.authoring",
                        capabilityId: "list-publication-operations",
                        input: { limit: 1 },
                        actor,
                    }),
                ).toMatchObject({ kind: "success", output: { items: [] } });
                const email = "native-governance@example.test";
                expect(await invoke("signup", { email, password: "Native-governance-password" }, true)).toMatchObject({
                    kind: "success",
                });
                const users = await invoke("list-users", { search: email, page: 1, limit: 1 });
                if (users.kind !== "success") {
                    throw new Error("Native user lookup failed");
                }
                member = (users.output as { users: { sub: string }[] }).users[0]!.sub;
                const input = { sub: member, enabled: true, expectedRevision: 0 };
                expect(await invoke("set-administrator", input)).toMatchObject({
                    kind: "success",
                    output: { sub: member, administrator: true, revision: 1 },
                });
                expect(await lease.resource.inspectActor({ kind: "user", subjectId: member })).toMatchObject({
                    kind: "administrator",
                    authorizationRevision: 1,
                });
                expect(
                    await lease.resource.invoker.invoke({
                        ...scope,
                        sourceId: "ulvia/cms.authoring",
                        capabilityId: "list-publication-operations",
                        input: { limit: 1 },
                        actor: { kind: "administrator", subjectId: member },
                    }),
                ).toMatchObject({ kind: "success", output: { items: [] } });
                const before = await db.collection("cms_administrator_authority").findOne({});
                expect(await invoke("set-administrator", { ...input, enabled: false })).toMatchObject({
                    kind: "declared-error",
                    errorCode: "REVISION_CONFLICT",
                });
                await expect(invoke("set-administrator", input, true)).rejects.toHaveProperty("code", "not_authorized");
                expect(
                    await invoke("set-administrator", { sub: administrator!, enabled: false, expectedRevision: 1 }),
                ).toMatchObject({ kind: "declared-error", errorCode: "CANNOT_REMOVE_SELF" });
                await expect(
                    lease.resource.invoker.invoke({
                        ...scope,
                        instanceId: "foreign",
                        sourceId: "ulvia/cms.access",
                        capabilityId: "set-administrator",
                        input,
                        actor,
                    }),
                ).rejects.toBeDefined();
                expect(await db.collection("cms_administrator_authority").findOne({})).toEqual(before);
                expect(
                    await invoke("set-administrator", { ...input, enabled: false, expectedRevision: 1 }),
                ).toMatchObject({ kind: "success", output: { administrator: false, revision: 2 } });
                expect(await old.countDocuments()).toBe(0);
            } finally {
                if (previous) {
                    await old.insertOne(previous);
                }
                lease.release();
            }
            await f.reopen();
            lease = await f.nativeHost().sourceGateway(f.instance);
            try {
                expect(await lease.resource.inspectActor({ kind: "user", subjectId: member })).toMatchObject({
                    kind: "user",
                    authorizationRevision: 2,
                });
                expect(await grants.get(administrator!)).toMatchObject({ enabled: true, revision: 1 });
            } finally {
                lease.release();
            }
        } finally {
            try {
                await closeFixture?.();
            } finally {
                await mongo.close();
            }
        }
    },
    180_000,
);
