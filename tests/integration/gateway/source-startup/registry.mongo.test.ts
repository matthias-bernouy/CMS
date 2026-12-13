import { expect, test, spyOn } from "bun:test";
import { MongoAdministratorGrantStore } from "@bernouy/cms-gateway/access/mongo";
import { contentMongo } from "../../content/mongo";
import { hostingRuntimeFixture } from "../../../../packages/runtimes/ulvia-provider-server/tests/hosting/runtime-fixture";
import { instanceDatabaseName } from "../../../../packages/runtimes/ulvia-provider-server/src/runtime/stores/storageRoots";

const integration = process.env.ULVIA_RUN_SOURCES_MIGRATION_MONGO === "1" ? test : test.skip;
integration(
    "Registry extends the native plan under current administrator authority without replacing other selections",
    async () => {
        const mongo = await contentMongo();
        try {
            const f = await hostingRuntimeFixture(mongo.url);
            try {
                const { instance } = await f.hosting.initialize();
                const db = f.client.db(instanceDatabaseName(instance.storageKey));
                const [sub] = await new MongoAdministratorGrantStore(db).list();
                const { source, target } = await f.host.registryPlan(instance);
                const before = await f.host.sourceGateway(instance);
                const initial = await before.resource.selections.get(before.resource.scope);
                before.release();
                const create = (actor: string) =>
                    f.provisioner.createRepository(instance.id, source, target, instance.revision, actor);
                await expect(create("foreign-user")).rejects.toThrow("authority");
                expect((await f.instances.get(instance.id))?.revision).toBe(instance.revision);
                expect(await f.provisioner.repositoryCreation(instance)).toBeNull();
                const write = f.sourceCredentials.create.bind(f.sourceCredentials);
                const fail = spyOn(f.sourceCredentials, "create").mockImplementation(async (input) => {
                    await write(input);
                    throw new Error("Interrupted Registry key write");
                });
                try {
                    await expect(create(sub!)).rejects.toThrow("Interrupted Registry key write");
                } finally {
                    fail.mockRestore();
                }
                const restored = (await f.instances.get(instance.id))!;
                expect(restored.status).toBe("ready");
                expect(restored.systemPlan).toEqual(instance.systemPlan);
                const retry = await f.host.registryPlan(restored);
                expect(retry).toEqual({ source, target });
                await expect(create(sub!)).rejects.toThrow("revision conflict");
                const lost = spyOn(f.transitions, "completeStep").mockRejectedValueOnce(
                    new Error("Lost Registry approval acknowledgement"),
                );
                try {
                    await expect(
                        f.provisioner.createRepository(
                            instance.id,
                            retry.source,
                            retry.target,
                            restored.revision,
                            sub!,
                        ),
                    ).rejects.toThrow("Lost Registry approval acknowledgement");
                } finally {
                    lost.mockRestore();
                }
                const committed = (await f.instances.get(instance.id))!;
                expect(committed.status).toBe("ready");
                expect(committed.systemPlan).toEqual(target);
                const resume = await f.host.registryPlan(committed);
                const next = await f.provisioner.createRepository(
                    instance.id,
                    resume.source,
                    resume.target,
                    committed.revision,
                    sub!,
                );
                expect(next.status).toBe("ready");
                expect(next.repository).toMatchObject({ configured: true, url: instance.cmsUrl });
                const after = await f.host.sourceGateway(next);
                try {
                    const updated = await after.resource.selections.get(after.resource.scope);
                    expect(updated?.selections.filter((pin) => pin.sourceId !== "ulvia/repository")).toEqual(
                        initial!.selections,
                    );
                    expect(updated?.selections.filter((pin) => pin.sourceId === "ulvia/repository")).toHaveLength(1);
                    expect(updated?.grants).toEqual(initial!.grants);
                    expect(updated?.revision).toBe(initial!.revision + 1);
                    expect(await after.resource.routes.resolve(after.resource.scope, "ulvia/repository")).toBeTruthy();
                } finally {
                    after.release();
                }
                const input = {
                    administratorSub: sub!,
                    expectedRevision: next.revision,
                    manifestDigest: target.manifest.digest,
                };
                await expect(
                    f.host.reviewSystemUpgrade(next, { ...input, administratorSub: "foreign-user" }),
                ).rejects.toThrow("administrator");
                const review = await f.host.reviewSystemUpgrade(next, input);
                expect(review.target.sources).toEqual(expect.arrayContaining(target.sources!));
                expect((await f.host.reviewSystemUpgrade(next, input)).planDigest).toBe(review.planDigest);
                expect(await db.collection("cms_provider_installations").countDocuments()).toBe(0);
                expect(await db.collection("cms_contract_selections").countDocuments()).toBe(0);
            } finally {
                await f.close();
            }
        } finally {
            await mongo.close();
        }
    },
    120_000,
);
