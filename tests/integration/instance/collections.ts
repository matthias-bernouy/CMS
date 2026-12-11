import { expect } from "bun:test";
import { docker } from "./containers";
import { exerciseCollectionCatalogue, observeRepositoryCall } from "./collection-catalogue";
import { exerciseUninstallation } from "./uninstallation";

type Call = (contract: string, capability: string, input?: Record<string, unknown>) => Promise<any>;

export function collectionSnapshot(namespace: string, macroMarker?: string) {
    const files = [
        {
            path: "definition.json",
            content: JSON.stringify({
                kind: "collection",
                protocol: "ulvia-collection/v1",
                schemaDialect: "ulvia-schema/v1",
                publisherId: namespace,
                collectionId: "ulvia/sdk-kit",
                version: "1.0.0",
                name: "collection.name",
                locale: "en",
            }),
        },
        {
            path: "translations/en/base.json",
            content: JSON.stringify({ "collection.name": "SDK kit", "bloc.label": "Panel" }),
        },
        {
            path: "blocs/sdk-kit-panel/definition.json",
            content: JSON.stringify({
                kind: "component",
                id: "ulvia--sdk-kit--panel",
                label: "bloc.label",
                description: "bloc.label",
                categories: ["bloc.label"],
                examples: ["panel"],
                defaultExample: "panel",
                root: { accepts: ["div"] },
                slots: { body: { accepts: [{ kind: "native-content", profile: "prose" }] } },
                uses: [],
                requires: [],
            }),
        },
        {
            path: "examples/panel/definition.json",
            content: JSON.stringify({
                id: "panel",
                label: "bloc.label",
                description: "bloc.label",
                previews: [{ id: "desktop", frame: { width: 640, height: 240 } }],
            }),
        },
        {
            path: "examples/panel/document.html",
            content: '<div cms-bloc="ulvia--sdk-kit--panel"><p slot="body">Created through SDK</p></div>',
        },
        { path: "blocs/sdk-kit-panel/markup.html", content: '<section><slot name="body"></slot></section>' },
    ];
    if (macroMarker) {
        files.push({
            path: "blocs/sdk-kit-panel/bloc.ts",
            content:
                'import { compute } from "./runtime/macro.ts" with { type: "macro" }; const value = compute(); export function mount(root: HTMLElement) { root.dataset.value = String(value); }',
        });
        files.push({
            path: "blocs/sdk-kit-panel/runtime/macro.ts",
            content: `export async function compute() { await Bun.write(${JSON.stringify(macroMarker)}, "unexpected"); return "macro"; }`,
        });
    }
    return JSON.stringify({ files });
}

export async function exerciseCollections(invoke: Call, namespace: string, providerName: string) {
    const call = observeRepositoryCall(invoke);
    const connection = await call("ulvia/cms.authoring", "get-connection");
    expect(connection.configured).toBe(true);
    await call("ulvia/cms.authoring", "claim-namespace", { namespace });
    const marker = `/tmp/${namespace}-macro-must-not-run`;
    const rejected = await call("ulvia/cms.authoring", "prepare-collection", {
        sourceJson: collectionSnapshot(namespace, marker),
    });
    expect(rejected.valid).toBe(false);
    expect((await docker(["exec", providerName, "test", "-e", marker], true)).code).not.toBe(0);
    const prepared = await call("ulvia/cms.authoring", "prepare-collection", {
        sourceJson: collectionSnapshot(namespace),
    });
    expect(prepared.valid).toBe(true);
    const published = await call("ulvia/cms.authoring", "publish-collection", {
        preparationId: prepared.preparationId,
        expectedDigest: prepared.digest,
    });
    expect(published.digest).toBe(prepared.digest);
    await exerciseCollectionCatalogue(call, published.digest, false);
    const current = await call("ulvia/cms.installations", "list-collection-installations");
    const installed = await call("ulvia/cms.installations", "install-collection", {
        expectedRevision: current.revision,
        targets: [
            {
                repositoryId: prepared.repositoryId,
                publisherId: namespace,
                collectionId: prepared.collectionId,
                version: prepared.version,
                digest: prepared.digest,
                approvedBrowserRiskDigest: prepared.approvedBrowserRiskDigest,
            },
        ],
    });
    expect(installed.items.some((item: { collectionId: string }) => item.collectionId === "ulvia/sdk-kit")).toBe(true);
    await exerciseCollectionCatalogue(call, published.digest, true);
    const sources = await call("ulvia/cms.authoring", "get-collection-sources", {
        namespace,
        collectionId: "ulvia/sdk-kit",
        version: "1.0.0",
    });
    expect(sources.releaseDigest).toBe(prepared.digest);
    await exerciseUninstallation(call, {
        repositoryId: prepared.repositoryId,
        publisherId: namespace,
        collectionId: prepared.collectionId,
        version: prepared.version,
        digest: prepared.digest,
        approvedBrowserRiskDigest: prepared.approvedBrowserRiskDigest,
    });
    return connection;
}

export async function exerciseContent(call: Call, cmsUrl: string) {
    const examples = await call("ulvia/cms.content", "examples.list", {
        collectionId: "ulvia/sdk-kit",
        locale: "en",
        limit: 1,
    });
    expect(examples.items[0]?.id).toBe("panel");
    const example = await call("ulvia/cms.content", "examples.get", {
        collectionId: "ulvia/sdk-kit",
        exampleId: "panel",
    });
    const page = await call("ulvia/cms.content", "pages.create", {
        content: example.document.html,
        path: "/sdk-regression",
        title: "SDK regression",
    });
    expect(page.content).toContain("Created through SDK");
    const replaced = await call("ulvia/cms.content", "pages.update", {
        id: page.id,
        expectedRevision: page.revision,
        content: example.document.html,
    });
    expect(replaced.id).toBe(page.id);
    expect(replaced.path).toBe("/sdk-regression");
    await call("ulvia/cms.content", "pages.publish", {
        id: page.id,
        expectedRevision: replaced.revision,
        visible: true,
    });
    const response = await fetch(`${cmsUrl}/sdk-regression`);
    expect(response.status).toBe(200);
    expect(await response.text()).toContain("Created through SDK");
}

export async function exerciseFiles(call: Call, cmsUrl: string, accessToken: string) {
    const bytes = new TextEncoder().encode("Local SDK file upload");
    const upload = await call("ulvia/cms.files", "workspace.upload.create", {
        filename: "sdk.txt",
        size: bytes.byteLength,
        contentType: "text/plain",
        visibility: "private",
    });
    expect(upload.uploadUrl.startsWith(`${cmsUrl}/.cms/call/ulvia/cms.files/uploads/`)).toBe(true);
    expect(
        (
            await fetch(upload.uploadUrl, {
                method: "PUT",
                headers: { Authorization: `Bearer ${accessToken}`, "Upload-Token": upload.uploadToken },
                body: bytes,
            })
        ).status,
    ).toBe(204);
    await call("ulvia/cms.files", "workspace.upload.complete", { uploadId: upload.uploadId });
    const workspace = await call("ulvia/cms.files", "workspace.get");
    const file = workspace.items.find((item: { name: string }) => item.name === "sdk.txt");
    expect(file).toBeDefined();
    const signed = await call("ulvia/cms.files", "workspace.files.sign", {
        fileId: file.fileId,
        generation: file.generation,
        expiresIn: 60,
    });
    const downloaded = await fetch(signed.url);
    expect(downloaded.status).toBe(200);
    expect(await downloaded.text()).toBe("Local SDK file upload");
}
