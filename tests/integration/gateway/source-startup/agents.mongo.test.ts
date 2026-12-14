import { expect, test } from "bun:test";
import { join } from "node:path";
import { MongoAdministratorGrantStore } from "@bernouy/cms-gateway/access/mongo";
import { ProviderIdentityAliases } from "@bernouy/cms-gateway/identity";
import { MongoIdentityService } from "@bernouy/cms-gateway/identity/mongo";
import { contentMongo } from "../../content/mongo";
import { instanceDatabaseName } from "../../../../packages/runtimes/ulvia-provider-server/src/runtime/stores/storageRoots";
import { hostingRuntimeFixture } from "../../../../packages/runtimes/ulvia-provider-server/tests/hosting/runtime-fixture";
import { executionCatalogue } from "../../../../packages/runtimes/ulvia-provider-server/src/runtime/instances/composition/execution/access/catalogue";
import { executionGateway } from "../../../../packages/runtimes/ulvia-provider-server/src/runtime/instances/composition/execution/access/sources";
import { sourceTestTransport } from "../../../../packages/runtimes/ulvia-provider-server/tests/hosting/bootstrap/sources/transport";

const integration = process.env.ULVIA_RUN_SOURCES_MIGRATION_MONGO === "1" ? test : test.skip;

async function profile(root: string) {
    const disk = join(root, "template");
    await Bun.write(disk, "test-only");
    const file = join(root, "execution.json");
    await Bun.write(
        file,
        JSON.stringify({
            format: "execution-profile/v4",
            piInstances: [],
            hostStateDirectory: join(root, "agent-host"),
            workspacesFile: join(root, "unallocated.json"),
            javascript: {
                root,
                rootfs: disk,
                workspaceTemplate: disk,
                directory: root,
                launcherImage: `launcher@sha256:${"a".repeat(64)}`,
                guestMemoryMiB: 256,
                hostMemoryMiB: 512,
                cpus: 1,
                processes: 64,
                maximumFileBytes: 1048576,
                maximumMachines: 1,
            },
            models: [
                {
                    ref: "fixture",
                    name: "Fixture",
                    model: "fixture",
                    kind: "codex-development",
                    directory: root,
                    maximumOutputTokens: 1024,
                },
            ],
            agentModelRef: "fixture",
            maximumAgentSeconds: 30,
        }),
    );
    return file;
}

integration(
    "native Agent selection separates Control, machine requests, administrators and operator diagnostics",
    async () => {
        const mongo = await contentMongo();
        const wire = sourceTestTransport();
        try {
            const f = await hostingRuntimeFixture(mongo.url, false, { origin: wire.origin, profile });
            try {
                const control = await f.hosting.initialize();
                const admin = async (storageKey: string) => {
                    const db = f.client.db(instanceDatabaseName(storageKey));
                    const [subjectId] = await new MongoAdministratorGrantStore(db).list();
                    return { subjectId: subjectId!, db };
                };
                const operator = await admin(control.instance.storageKey);
                const alias = await new ProviderIdentityAliases(new MongoIdentityService(operator.db)).getOrCreate(
                    { providerId: control.instance.systemPlan!.manifest.providerId },
                    operator.subjectId,
                );
                const agentIds = ["ulvia/agents", "ulvia/llm", "ulvia/sandbox"];
                expect(control.instance.systemPlan!.sources!.filter((pin) => agentIds.includes(pin.sourceId))).toEqual(
                    [],
                );
                const created = await f.hosting.services.instances.create(
                    { instanceId: control.instance.id, subjectId: alias },
                    {
                        requestId: crypto.randomUUID(),
                        label: "Agent site",
                        origin: "http://agents.localhost",
                        administrator: { email: "member@example.test", password: "isolated-agent-password" },
                    },
                );
                const instance = (await f.instances.get(created.instance.id))!;
                const { subjectId } = await admin(instance.storageKey);
                wire.release();
                const server = await f.startProvider(wire.port);
                try {
                    const lease = await f.host.sourceGateway(instance);
                    try {
                        const gateway = lease.resource;
                        const client = executionGateway(gateway);
                        const selected = await client.selectedIds();
                        expect(selected).toEqual(expect.arrayContaining(agentIds));
                        expect(selected).not.toContain("ulvia/agents.operator");
                        const actor = { kind: "administrator" as const, subjectId };
                        const request = {
                            ...gateway.scope,
                            sourceId: "ulvia/agents",
                            capabilityId: "conversations.list",
                            actor,
                            input: {},
                        };
                        await expect(
                            gateway.invoker.invoke({ ...request, actor: { kind: "anonymous" } }),
                        ).rejects.toThrow();
                        await expect(
                            gateway.invoker.invoke({ ...request, actor: { ...actor, subjectId: operator.subjectId } }),
                        ).rejects.toThrow();
                        expect(await gateway.invoker.invoke(request)).toMatchObject({
                            kind: "success",
                            output: { items: [] },
                        });
                        const agent = (await gateway.routes.resolve(gateway.scope, "ulvia/agents"))!;
                        const machine = await client.machine(agent);
                        await expect(
                            client.invoker.resolveContract({ siteId: "foreign", contractId: "ulvia/agents" }),
                        ).rejects.toThrow("Foreign execution site");
                        const current = await gateway.inspectActor(actor);
                        if (current?.kind !== "administrator") {
                            throw new Error("Missing current administrator");
                        }
                        const catalogue = executionCatalogue(client);
                        const prepared = await catalogue.prepare("ulvia/cms.content", "pages.list", {
                            siteId: gateway.scope.siteId,
                            actor,
                        });
                        if (!prepared) {
                            throw new Error("Missing Content target");
                        }
                        expect(prepared.description).not.toHaveProperty("expectedTarget");
                        const requestId = crypto.randomUUID();
                        const grant = await gateway.delegations.issue({
                            route: agent,
                            actor: current,
                            capabilityId: "runs.create",
                            requestId,
                            deadline: Date.now() + 15000,
                        });
                        if (!grant) {
                            throw new Error("Missing Agent delegation");
                        }
                        const delegated = (
                            contractId = "ulvia/cms.content",
                            capabilityId = "pages.list",
                            target = prepared.expectedTarget,
                        ) =>
                            client.invoker.invoke({
                                siteId: gateway.scope.siteId,
                                actor: machine,
                                contractId,
                                capabilityId,
                                input: {},
                                ...(contractId === "ulvia/cms.content" ? { expectedTarget: target } : {}),
                                delegationTicket: grant.ticket,
                            });
                        try {
                            await expect(
                                delegated("ulvia/cms.content", "pages.list", {
                                    ...prepared.expectedTarget,
                                    installationId: "another-installation",
                                }),
                            ).rejects.toMatchObject({ code: "stale_route" });
                            expect(await delegated()).toMatchObject({ kind: "success" });
                            expect(await delegated("ulvia/cms.installations", "initialization.status")).toMatchObject({
                                kind: "declared-error",
                                errorCode: "FORBIDDEN",
                            });
                        } finally {
                            await gateway.delegations.close({ ...gateway.scope, requestId, ticket: grant.ticket });
                        }
                        await expect(delegated()).rejects.toThrow();
                        const models = {
                            ...gateway.scope,
                            sourceId: "ulvia/llm",
                            capabilityId: "models.list",
                            input: {},
                        };
                        expect(await gateway.invoker.invoke({ ...models, actor: machine })).toMatchObject({
                            kind: "success",
                        });
                        await expect(
                            gateway.invoker.invoke({
                                ...models,
                                actor: { ...machine, credentialFingerprint: "sha256:" + "b".repeat(64) },
                            }),
                        ).rejects.toThrow();
                        await expect(
                            gateway.invoker.invoke({ ...request, sourceId: "ulvia/agents.operator" }),
                        ).rejects.toThrow();
                    } finally {
                        lease.release();
                    }
                } finally {
                    await server.stop();
                }
            } finally {
                await f.close();
            }
        } finally {
            wire.release();
            await mongo.close();
        }
    },
    180_000,
);
