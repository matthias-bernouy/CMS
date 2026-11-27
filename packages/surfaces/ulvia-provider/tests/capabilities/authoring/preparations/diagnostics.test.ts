import { authoringTransport } from "../transport";
import { invokeHttp, resolvedContract } from "../../../execution/messages/fixtures";
import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DefaultProviderCapabilityDispatcher } from "@bernouy/ulvia-provider";
import { mountAuthoringForTest } from "../mount";
import { localAuthoring } from "./localAuthoring";

test("invalid collection sources return bounded actionable diagnostics and never request publication authority", async () => {
    const root = await mkdtemp(join(tmpdir(), "authoring-diagnostics-"));
    let credentialRequests = 0;
    const authoring = localAuthoring(root, () => {
        credentialRequests++;
    });
    const dispatcher = new DefaultProviderCapabilityDispatcher();
    await mountAuthoringForTest(dispatcher, authoring);
    try {
        const response = await invokeHttp(
            await resolvedContract("ulvia/cms.authoring"),
            dispatcher,
            "prepare-collection",
            { sourceJson: JSON.stringify({ files: [{ path: "../escape", content: "unsafe" }] }) },
        );
        expect(response.status).toBe(200);
        const result = await response.json();
        expect(result.valid).toBe(false);
        expect(result.diagnostics[0]!.message).toContain("source path");
        expect(result.diagnostics[0]!.message).not.toContain(root);
        expect(credentialRequests).toBe(0);
    } finally {
        await rm(root, { recursive: true, force: true });
    }
});

test("the expanded source getter preserves administrator and instance fences and legacy output bounds", async () => {
    const sourceJson = JSON.stringify({
        files: Array.from({ length: 3 }, (_, index) => ({
            path: index ? `texts/${index}.json` : "definition.json",
            content: "x".repeat(512 * 1024),
        })),
    });
    let reads = 0;
    const snapshot = { sourceJson, releaseDigest: `sha256:${"a".repeat(64)}` };
    const { call } = await authoringTransport({
        sources: async () => {
            reads++;
            return snapshot;
        },
    });
    const input = { namespace: "publisher", id: "publisher/kit", kind: "collection", version: "1.0.0" };
    expect((await call("get-source-snapshot", input, { claims: { actorKind: "user" } })).status).toBe(403);
    expect((await call("get-source-snapshot", input, { claims: { instanceId: "instance-b" } })).status).toBe(401);
    expect(reads).toBe(0);
    const response = await call("get-source-snapshot", input);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(snapshot);
    const old = await call("get-collection-sources", {
        namespace: "publisher",
        collectionId: "publisher/kit",
        version: "1.0.0",
    });
    expect(old.status).toBe(422);
    expect(reads).toBe(2);
});

test.each(["translations/en/base.json", "bootstrap.json"])(
    "preparation names the invalid JSON file %s in its admitted response",
    async (path) => {
        const root = await mkdtemp(join(tmpdir(), "authoring-json-diagnostics-"));
        try {
            const source = {
                files: [
                    {
                        path: "definition.json",
                        content: JSON.stringify({
                            kind: "collection",
                            protocol: "ulvia-collection/v1",
                            schemaDialect: "ulvia-schema/v1",
                            publisherId: "publisher",
                            collectionId: "publisher/kit",
                            version: "1.0.0",
                            name: "collection.name",
                            locale: "en",
                            exports: "*",
                        }),
                    },
                    { path: "translations/en/base.json", content: '{"collection.name":"Kit"}' },
                ],
            };
            const existing = source.files.find((file: { path: string }) => file.path === path);
            if (existing) {
                existing.content = "{ invalid";
            } else {
                source.files.push({ path, content: "{ invalid" });
            }
            const authoring = localAuthoring(root);
            const { call } = await authoringTransport({ prepare: (sourceJson) => authoring.prepare(sourceJson) });
            const response = await call("prepare-collection", { sourceJson: JSON.stringify(source) });
            expect(response.status).toBe(200);
            const result = await response.json();
            expect(result.valid).toBe(false);
            expect(result.preparationId).toBeUndefined();
            expect(result.diagnostics[0].message).toContain(path);
            expect(result.diagnostics[0].message).not.toContain(root);
        } finally {
            await rm(root, { recursive: true, force: true });
        }
    },
);
