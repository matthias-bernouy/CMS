import { expect, test, spyOn } from "bun:test";
import { contentMongo } from "../../content/mongo";
import { ordinarySourceHostFixture } from "./fixture";
import { instanceDatabaseName } from "../../../../packages/runtimes/ulvia-provider-server/src/runtime/stores/storageRoots";
import { MongoAdministratorGrantStore } from "@bernouy/cms-gateway/access/mongo";
import { SOURCE_RUNTIME_REPORT_PATH } from "@bernouy/ulvia-sources/runtime";
import { signSourceInvocationToken } from "@bernouy/cms-gateway/source/protocol";
import { measureQuietOrdinarySourceQuery } from "./measure";
import { rotateMountedSource } from "./rotation";

const integration = process.env.ULVIA_RUN_SOURCES_MIGRATION_MONGO === "1" ? test : test.skip;
integration(
    "ordinary instance host mounts migrated native Sources, dispatches actual Content and Access, and reopens business data",
    async () => {
        const mongo = await contentMongo();
        let closeFixture: (() => Promise<void>) | undefined;
        try {
            const f = await ordinarySourceHostFixture(mongo.url);
            closeFixture = f.close;
            const scope = { instanceId: f.instance.id, siteId: "default" };
            const db = f.client.db(instanceDatabaseName(f.instance.storageKey));
            const [administrator] = await new MongoAdministratorGrantStore(db).list();
            let lease = await f.nativeHost().sourceGateway(f.instance);
            try {
                const installed = (await lease.resource.installations.page({ limit: 100 })).items;
                expect(installed.length).toBeGreaterThan(10);
                const selected = (await lease.resource.selections.get(scope))!;
                for (const pin of selected.selections) {
                    expect(
                        installed.find(
                            (row) =>
                                row.installation.approval.source.sourceId === pin.sourceId &&
                                row.installation.id === pin.installationId,
                        )?.observation?.report.protocol,
                    ).toBe("ulvia-source-runtime/v1");
                }
                const content = installed.find(
                    (row) => row.installation.approval.source.sourceId === "ulvia/cms.content",
                )!;
                const reference = { ...scope, sourceId: "ulvia/cms.content", installationId: content.installation.id };
                const key = await f.sourceCredentials.read({
                    ...reference,
                    direction: "forward",
                    credentialRef: content.installation.credentialRef,
                });
                const report = await fetch(`${f.origin}${SOURCE_RUNTIME_REPORT_PATH}`, {
                    headers: { authorization: `Bearer ${key!.secret}` },
                });
                expect(report.status).toBe(200);
                expect(await report.json()).toMatchObject({
                    protocol: "ulvia-source-runtime/v1",
                    source: content.installation.approval.source,
                    instanceId: content.installation.runtimeInstanceId,
                });
                const opening = spyOn(f.nativeHost(), "sourceRuntime");
                const now = Math.floor(Date.now() / 1000);
                const token = signSourceInvocationToken(key!.secret, {
                    protocol: "ulvia-source-invocation/v1",
                    requestId: crypto.randomUUID(),
                    instanceId: "instance:foreign",
                    siteId: scope.siteId,
                    runtimeInstanceId: content.installation.runtimeInstanceId,
                    accountId: content.installation.accountId,
                    installationId: content.installation.id,
                    authorityDigest: content.authorityDigest,
                    source: content.installation.approval.source,
                    requested: content.installation.approval.source,
                    capabilityId: "pages.list",
                    binding: { id: "http", transport: "http" },
                    actor: { kind: "anonymous" },
                    issuedAt: now,
                    expiresAt: now + 30,
                });
                try {
                    const foreign = await fetch(`${f.origin}/pages`, { headers: { authorization: `Bearer ${token}` } });
                    expect(foreign.status).toBe(401);
                    await foreign.body?.cancel();
                    expect(opening).not.toHaveBeenCalled();
                } finally {
                    opening.mockRestore();
                }
                const actor = { kind: "administrator" as const, subjectId: administrator! };
                const created = await lease.resource.invoker.invoke({
                    ...scope,
                    sourceId: "ulvia/cms.content",
                    capabilityId: "pages.create",
                    input: { path: "/source-host", title: "Native Source host" },
                    actor,
                });
                expect(created).toMatchObject({
                    kind: "success",
                    output: { path: "/source-host", title: "Native Source host" },
                });
                const anonymousQuery = async () => {
                    expect(
                        await lease.resource.invoker.invoke({
                            ...scope,
                            sourceId: "ulvia/cms.access",
                            capabilityId: "resolve-actor",
                            input: {},
                            actor: { kind: "anonymous" },
                        }),
                    ).toMatchObject({ kind: "success", output: { state: "anonymous" } });
                };
                const administratorQuery = async () => {
                    expect(
                        (
                            await lease.resource.invoker.invoke({
                                ...scope,
                                sourceId: "ulvia/cms.content",
                                capabilityId: "pages.list",
                                input: {},
                                actor,
                            })
                        ).kind,
                    ).toBe("success");
                };
                await anonymousQuery();
                await administratorQuery();
                const anonymous = await measureQuietOrdinarySourceQuery(f.client, db.databaseName, anonymousQuery);
                const administratorCost = await measureQuietOrdinarySourceQuery(
                    f.client,
                    db.databaseName,
                    administratorQuery,
                );
                console.info(
                    "ordinary-source-host.cost",
                    JSON.stringify({ anonymous, administrator: administratorCost }),
                );
                expect(anonymous).toMatchObject({ writes: 0, sourceMetadata: 0 });
                expect(administratorCost).toMatchObject({ writes: 0, sourceMetadata: 0 });
                await rotateMountedSource({
                    gateway: lease.resource,
                    credentials: f.sourceCredentials,
                    scope,
                    installed: content,
                    origin: f.origin,
                });
                await administratorQuery();
                const denied = () =>
                    lease.resource.invoker.invoke({
                        ...scope,
                        sourceId: "ulvia/cms.content",
                        capabilityId: "pages.create",
                        input: { path: "/refused", title: "Refused" },
                        actor: { kind: "anonymous" },
                    });
                await expect(denied()).rejects.toMatchObject({ code: "not_authorized" });
                await expect(
                    lease.resource.invoker.invoke({
                        ...scope,
                        instanceId: "instance:foreign",
                        sourceId: "ulvia/cms.content",
                        capabilityId: "pages.list",
                        input: {},
                        actor,
                    }),
                ).rejects.toBeDefined();
            } finally {
                lease.release();
            }
            await f.reopen();
            lease = await f.nativeHost().sourceGateway(f.instance);
            try {
                const result = await lease.resource.invoker.invoke({
                    ...scope,
                    sourceId: "ulvia/cms.content",
                    capabilityId: "pages.list",
                    input: {},
                    actor: { kind: "administrator", subjectId: administrator! },
                });
                expect(result.kind).toBe("success");
                expect(result.output).toMatchObject({ items: [expect.objectContaining({ path: "/source-host" })] });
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
