import { beforeAll, afterAll, describe, expect, test } from "bun:test";
import { nativeRuntimeFixture } from "./fixture";
import { contentMongo } from "../../content/mongo";

describe.skipIf(process.env.ULVIA_RUN_SOURCES_MIGRATION_MONGO !== "1")("native production Gateway composition", () => {
    let mongo: Awaited<ReturnType<typeof contentMongo>>;
    beforeAll(async () => {
        mongo = await contentMongo();
    }, 30_000);
    afterAll(async () => {
        await mongo?.close();
    }, 30_000);

    test("real scoped Mongo stores and signed SDK HTTP survive reopening; current browser, machine and realm refusals prevent effects", async () => {
        const f = await nativeRuntimeFixture(mongo.client.db(`source_runtime_${crypto.randomUUID()}`));
        let server: ReturnType<typeof Bun.serve> | undefined;
        try {
            const write = (
                actor = { kind: "administrator" as const, subjectId: "cms-user", authorizationRevision: 1 },
            ) =>
                f.gateway().invoker.invoke({
                    ...f.scope,
                    sourceId: "example/notes",
                    capabilityId: "notes.write",
                    input: { text: "after" },
                    actor,
                });
            expect((await write()).kind).toBe("success");
            expect(f.state.writes).toBe(1);
            const aliases = await f.db.collection("cms_identity_aliases").find({}).toArray();
            expect(aliases).toHaveLength(1);
            expect(aliases[0]!.authority).toBe("ulvia/primary-provider");
            expect(aliases[0]!.value).not.toBe("cms-user");
            const before = f.state.probes;
            f.state.browser.enabled = false;
            await expect(write()).rejects.toMatchObject({ code: "not_authorized" });
            expect(f.state.writes).toBe(1);
            expect(f.state.probes).toBe(before + 1); // Only the restricted Access inspection reaches a Source.
            f.state.browser.enabled = true;
            f.state.browser.administrator = false;
            f.state.browser.revision++;
            await expect(write()).rejects.toMatchObject({ code: "not_authorized" });
            f.state.browser.administrator = true;
            await expect(write()).rejects.toMatchObject({ code: "not_authorized" });
            await f.reopen();
            expect((await write({ kind: "administrator", subjectId: "cms-user", authorizationRevision: 2 })).kind).toBe(
                "success",
            );
            expect(f.state.writes).toBe(2);
            expect(await f.db.collection("cms_identity_aliases").countDocuments()).toBe(1);
            server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: (request) => f.gateway().fetch(request) });
            const origin = `http://127.0.0.1:${server.port}`;
            const caller = f.keys.get("example/caller")!,
                unrelated = f.keys.get("ulvia/cms.access")!;
            const target = (await f.gateway().routes.resolve(f.scope, "example/notes"))!.requested;
            const machine = (token: string, method = "POST") =>
                fetch(`${origin}/.cms/call/example/notes/notes`, {
                    method,
                    headers: {
                        authorization: `Bearer ${token}`,
                        "content-type": "application/json",
                        "x-ulvia-source-version": target.version,
                        "x-ulvia-source-digest": target.digest,
                    },
                    body: JSON.stringify({ text: "machine" }),
                });
            let response = await machine(caller.returning);
            expect(response.status).toBe(200);
            expect(await response.json()).toBe(true);
            expect(f.state.writes).toBe(3);
            response = await machine(unrelated.returning);
            expect(response.status).toBe(403);
            await response.arrayBuffer();
            expect(f.state.writes).toBe(3);
            const selections = f.gateway().selections;
            const selection = (await selections.get(f.scope))!;
            await selections.replace(f.scope, selection.selections, selection.revision, {
                default: "allow-selected",
                denied: [{ sourceId: "example/notes", capabilityId: "notes.write" }],
            });
            response = await machine(caller.returning);
            expect(response.status).toBe(403);
            await response.arrayBuffer();
            expect(f.state.writes).toBe(3);
            response = await machine(caller.forward);
            expect(response.status).toBe(401);
            await response.arrayBuffer();
            const returning = {
                ...caller.reference,
                direction: "return" as const,
                credentialRef: caller.gatewayCredentialRef,
            };
            const key = (await f.credentials.state(returning))!;
            await f.credentials.revoke(returning, key.revision);
            response = await machine(caller.returning);
            expect(response.status).toBe(401);
            await response.arrayBuffer();
            f.state.active = false;
            const probes = f.state.probes;
            await expect(
                write({ kind: "administrator", subjectId: "cms-user", authorizationRevision: 2 }),
            ).rejects.toMatchObject({ code: "not_authorized" });
            expect(f.state.probes).toBe(probes);
            expect(f.state.writes).toBe(3);
            const tables = (await f.db.listCollections({}, { nameOnly: true }).toArray()).map(({ name }) => name);
            expect(tables).toContain("cms_source_installations");
            expect(tables).toContain("cms_source_selections");
            expect(tables).toContain("cms_source_command_audit");
            expect(tables).not.toContain("cms_provider_installations");
            expect(tables).not.toContain("cms_contract_selections");
            expect(tables).not.toContain("cms_provider_gateway_credentials");
            expect(
                await f.db.collection("cms_source_command_audit").countDocuments({ "event.stage": "completed" }),
            ).toBe(3);
        } finally {
            await server?.stop(true);
            await f.close();
        }
    }, 30_000);
});
