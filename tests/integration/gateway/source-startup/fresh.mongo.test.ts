import { SourceApiCatalogue } from "@bernouy/repository/sources/execution";
import { initializationExecution } from "../../../../packages/runtimes/ulvia-provider-server/src/runtime/stores/collections/initializationExecution";
import { expect, test } from "bun:test";
import { contentMongo } from "../../content/mongo";
import { ordinarySourceHostFixture } from "../source-host/fixture";
import { instanceDatabaseName } from "../../../../packages/runtimes/ulvia-provider-server/src/runtime/stores/storageRoots";
import { MongoAdministratorGrantStore } from "@bernouy/cms-gateway/access/mongo";

const integration = process.env.ULVIA_RUN_SOURCES_MIGRATION_MONGO === "1" ? test : test.skip;

integration(
    "fresh Control creates independent local Sources and reopens without a migration",
    async () => {
        const mongo = await contentMongo();
        try {
            const f = await ordinarySourceHostFixture(mongo.url, undefined, "fresh");
            try {
                const db = f.client.db(instanceDatabaseName(f.instance.storageKey));
                expect((await f.maintenancePlan()).migrations).toEqual([]);
                const [sub] = await new MongoAdministratorGrantStore(db).list();
                let fingerprint: string | undefined;
                const fingerprints = new Set<string>();
                for (let attempt = 0; attempt < 2; attempt++) {
                    if (attempt) {
                        await f.reopen();
                    }
                    const lease = await f.nativeHost().sourceGateway(f.instance);
                    const gateway = lease.resource;
                    try {
                        const installed = await gateway.installations.page({ limit: 100 });
                        const selected = await gateway.selections.get(gateway.scope);
                        expect(installed.items.length).toBeGreaterThan(10);
                        expect(selected?.selections).toHaveLength(installed.items.length - 1);
                        expect(selected?.selections.some((pin) => pin.sourceId === "ulvia/cms.forms")).toBeFalse();
                        expect(
                            selected?.selections.some((pin) => pin.sourceId === "ulvia/provider.connections"),
                        ).toBeFalse();
                        const read = initializationExecution(gateway, new SourceApiCatalogue(gateway.sources));
                        const evidence = await read();
                        expect(evidence.selected.length).toBe(selected!.selections.length);
                        expect(evidence.denied).toEqual([]);
                        if (fingerprint) {
                            expect(evidence.fingerprint).toBe(fingerprint);
                        }
                        fingerprint = evidence.fingerprint;
                        const current = new Set<string>();
                        for (const { installation, observation } of installed.items) {
                            expect(observation?.report.status).toBe("ready");
                            const ref = {
                                ...gateway.scope,
                                sourceId: installation.approval.source.sourceId,
                                installationId: installation.id,
                            };
                            for (const direction of ["forward", "return"] as const) {
                                const key = await f.sourceCredentials.state({
                                    ...ref,
                                    direction,
                                    credentialRef:
                                        direction === "forward"
                                            ? installation.credentialRef
                                            : installation.gatewayCredentialRef!,
                                });
                                expect(key?.status).toBe("active");
                                current.add(key!.fingerprint);
                            }
                        }
                        expect(current.size).toBe(installed.items.length * 2);
                        if (!attempt) {
                            for (const key of current) {
                                fingerprints.add(key);
                            }
                        }
                        expect(current).toEqual(fingerprints);
                        expect(
                            await gateway.invoker.invoke({
                                ...gateway.scope,
                                sourceId: "ulvia/cms.installations",
                                capabilityId: "initialization.status",
                                actor: { kind: "administrator", subjectId: sub! },
                                input: {},
                            }),
                        ).toMatchObject({ kind: "success", output: { status: "pending" } });
                        if (attempt === 1) {
                            const pin = selected!.selections.find((entry) => entry.sourceId === "ulvia/cms.content")!;
                            const reference = {
                                ...gateway.scope,
                                sourceId: pin.sourceId,
                                installationId: pin.installationId,
                            };
                            const row = (await gateway.installations.get(reference))!;
                            await gateway.installations.setStatus(reference, row.revision, "disabled");
                            await expect(read()).rejects.toThrow();
                        }
                        for (const name of [
                            "cms_contract_selections",
                            "cms_provider_installations",
                            "cms_manifest_heads",
                            "cms_manifest_artifacts",
                            "cms_source_state_transitions",
                        ]) {
                            expect(await db.collection(name).countDocuments()).toBe(0);
                        }
                    } finally {
                        lease.release();
                    }
                }
            } finally {
                await f.close();
            }
        } finally {
            await mongo.close();
        }
    },
    180_000,
);
