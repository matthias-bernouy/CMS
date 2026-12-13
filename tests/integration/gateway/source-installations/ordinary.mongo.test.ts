import { expect, test } from "bun:test";
import { MongoAdministratorGrantStore } from "@bernouy/cms-gateway/access/mongo";
import { signSourceInvocationToken } from "@bernouy/cms-gateway/source/protocol";
import type { SourceSelectionSummary, SourceInstallationSummary } from "@bernouy/repository/sources/runtime";
import { contentMongo } from "../../content/mongo";
import { ordinarySourceHostFixture } from "../source-host/fixture";
import { instanceDatabaseName } from "../../../../packages/runtimes/ulvia-provider-server/src/runtime/stores/storageRoots";
const integration = process.env.ULVIA_RUN_SOURCES_MIGRATION_MONGO === "1" ? test : test.skip;
integration(
    "ordinary native Installations administers scoped Sources and refuses a forged administrator even with its actual forward key",
    async () => {
        const mongo = await contentMongo();
        let closeFixture: (() => Promise<void>) | undefined;
        try {
            const f = await ordinarySourceHostFixture(mongo.url);
            closeFixture = f.close;
            const db = f.client.db(instanceDatabaseName(f.instance.storageKey));
            const [administrator] = await new MongoAdministratorGrantStore(db).list();
            const scope = { instanceId: f.instance.id, siteId: "default" };
            const lease = await f.nativeHost().sourceGateway(f.instance);
            try {
                const gateway = lease.resource;
                const invoke = (capabilityId: string, input: unknown) =>
                    gateway.invoker.invoke({
                        ...scope,
                        sourceId: "ulvia/cms.installations",
                        capabilityId,
                        input,
                        actor: { kind: "administrator", subjectId: administrator! },
                    });
                const page = await invoke("sources.installations.list", { limit: 1 });
                expect(page).toMatchObject({ kind: "success" });
                if (page.kind !== "success") {
                    throw new Error("Native Source page failed");
                }
                const first = page.output as { items: SourceInstallationSummary[]; nextCursor: string };
                expect(first.items).toHaveLength(1);
                expect(first.nextCursor).toBeString();
                expect(first.items[0]).not.toHaveProperty("credentialRef");
                expect(first.items[0]).not.toHaveProperty("configuration");
                const next = await invoke("sources.installations.list", { limit: 1, after: first.nextCursor });
                expect(next).toMatchObject({ kind: "success" });
                if (next.kind === "success") {
                    expect((next.output as { items: SourceInstallationSummary[] }).items[0]!.sourceId).not.toBe(
                        first.items[0]!.sourceId,
                    );
                }
                expect(
                    await invoke("sources.installations.list", {
                        limit: 1,
                        sourceId: "ulvia/cms.access",
                        after: first.nextCursor,
                    }),
                ).toMatchObject({ kind: "declared-error", errorCode: "INVALID_INPUT" });
                const selected = await invoke("sources.selections.get", {});
                expect(selected).toMatchObject({ kind: "success" });
                if (selected.kind !== "success") {
                    throw new Error("Native Source selections failed");
                }
                const selection = selected.output as SourceSelectionSummary;
                expect(
                    await invoke("sources.selections.replace", {
                        expectedRevision: selection.revision,
                        selections: selection.selections.filter(
                            ({ sourceId }) => sourceId !== "ulvia/cms.installations",
                        ),
                        grants: selection.grants,
                    }),
                ).toMatchObject({ kind: "declared-error", errorCode: "FORBIDDEN" });
                expect((await gateway.selections.current(scope))?.revision).toBe(selection.revision);
                const nextGrants = {
                    default: "allow-selected" as const,
                    denied: [{ sourceId: "ulvia/cms.installations", capabilityId: "documentation.search" }],
                };
                expect(
                    await invoke("sources.selections.replace", {
                        expectedRevision: selection.revision,
                        selections: selection.selections,
                        grants: nextGrants,
                    }),
                ).toMatchObject({ kind: "success", output: { revision: selection.revision + 1, grants: nextGrants } });
                await expect(invoke("documentation.search", { query: "Source installations" })).rejects.toHaveProperty(
                    "code",
                    "not_authorized",
                );
                const source = (await gateway.routes.resolve(scope, "ulvia/cms.installations"))!;
                const target = (await gateway.routes.resolve(scope, "ulvia/cms.email-templates"))!;
                const input = {
                    sourceId: "ulvia/cms.email-templates",
                    installationId: target.installation.installation.id,
                    expectedRevision: target.installation.revision,
                    status: "disabled",
                };
                const installed = source.installation.installation;
                const forward = await f.sourceCredentials.read({
                    ...scope,
                    sourceId: "ulvia/cms.installations",
                    installationId: installed.id,
                    direction: "forward",
                    credentialRef: installed.credentialRef,
                });
                const alias = await gateway.identities.getOrCreate(
                    { authorityId: installed.authorityId },
                    administrator!,
                );
                const now = Math.floor(Date.now() / 1000);
                const requestId = crypto.randomUUID();
                const token = signSourceInvocationToken(forward!.secret, {
                    protocol: "ulvia-source-invocation/v1",
                    ...scope,
                    requestId,
                    runtimeInstanceId: installed.runtimeInstanceId,
                    accountId: installed.accountId,
                    installationId: installed.id,
                    authorityDigest: source.installation.authorityDigest,
                    source: installed.approval.source,
                    requested: source.requested,
                    capabilityId: "sources.installations.set-status",
                    binding: { id: "http", transport: "http" },
                    actor: { kind: "administrator", subjectId: alias },
                    issuedAt: now,
                    expiresAt: now + 30,
                });
                const forged = await fetch(`${f.origin}/sources/installations/set-status`, {
                    method: "POST",
                    headers: {
                        authorization: `Bearer ${token}`,
                        "content-type": "application/json",
                        "x-ulvia-request-id": requestId,
                    },
                    body: JSON.stringify(input),
                });
                expect(forged.status).toBe(403);
                await forged.body?.cancel();
                const reference = {
                    ...scope,
                    sourceId: "ulvia/cms.email-templates",
                    installationId: input.installationId,
                };
                expect((await gateway.installations.get(reference))?.installation.status).toBe("enabled");
                expect(await invoke("sources.installations.set-status", input)).toMatchObject({
                    kind: "success",
                    output: { status: "disabled", revision: input.expectedRevision + 1 },
                });
                expect(await invoke("sources.installations.set-status", { ...input, status: "enabled" })).toMatchObject(
                    { kind: "declared-error", errorCode: "REVISION_CONFLICT" },
                );
                expect(
                    await invoke("sources.installations.set-status", {
                        sourceId: "ulvia/cms.access",
                        installationId: installed.id,
                        expectedRevision: 1,
                        status: "disabled",
                    }),
                ).toMatchObject({ kind: "declared-error", errorCode: "FORBIDDEN" });
            } finally {
                lease.release();
            }
            await f.reopen();
            const reopened = await f.nativeHost().sourceGateway(f.instance);
            try {
                expect(
                    await reopened.resource.invoker.invoke({
                        ...scope,
                        sourceId: "ulvia/cms.installations",
                        capabilityId: "sources.selections.get",
                        input: {},
                        actor: { kind: "administrator", subjectId: administrator! },
                    }),
                ).toMatchObject({
                    kind: "success",
                    output: {
                        revision: 2,
                        grants: {
                            denied: [{ sourceId: "ulvia/cms.installations", capabilityId: "documentation.search" }],
                        },
                    },
                });
                const page = await reopened.resource.installations.page({
                    sourceId: "ulvia/cms.email-templates",
                    limit: 1,
                });
                expect(page.items[0]?.installation.status).toBe("disabled");
            } finally {
                reopened.release();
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
