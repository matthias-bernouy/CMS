import { expect } from "bun:test";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { RemoteRepositoryClient } from "@bernouy/repository/repository/publication";
import { collectionSnapshot } from "../../../../../../../../tests/integration/instance/collections";
import { hash } from "./registry";
import type { UpgradeFixture } from "../fixture";

type Call = (contract: string, path: string, method?: string, input?: unknown) => Promise<any>;

/** The actual predecessor authors, publishes and installs a v1 collection with retained examples. */
export async function seedLegacyCollection(f: UpgradeFixture, call: Call) {
    const blocDirectory = "blocs/ulvia--sdk-kit--panel";
    const source: { files: { path: string; content: string }[] } = JSON.parse(collectionSnapshot("ulvia"));
    for (const file of source.files) {
        file.path = file.path.replace("blocs/sdk-kit-panel/", `${blocDirectory}/`);
    }
    const sourceJson = JSON.stringify(source);
    const prepared = await call("ulvia/cms.authoring", "/prepare-collection", "POST", { sourceJson });
    expect(prepared.valid, JSON.stringify(prepared.diagnostics)).toBe(true);
    await call("ulvia/cms.authoring", "/publish-collection", "POST", {
        preparationId: prepared.preparationId,
        expectedDigest: prepared.digest,
    });
    const installed = await call("ulvia/cms.installations", "/list-collection-installations");
    await call("ulvia/cms.installations", "/install-collection", "POST", {
        expectedRevision: installed.revision,
        targets: [
            {
                repositoryId: prepared.repositoryId,
                publisherId: "ulvia",
                collectionId: prepared.collectionId,
                version: prepared.version,
                digest: prepared.digest,
                approvedBrowserRiskDigest: prepared.approvedBrowserRiskDigest,
            },
        ],
    });
    const page = await call("ulvia/cms.content", "/pages/create", "POST", {
        path: "/legacy-bloc",
        title: "Retained collection document",
        content: '<div cms-bloc="ulvia--sdk-kit--panel"><p slot="body">Created through SDK</p></div>',
    });
    await call("ulvia/cms.content", "/pages/publish", "POST", {
        id: page.id,
        expectedRevision: page.revision,
        visible: true,
    });
    const sources = () =>
        call("ulvia/cms.authoring", "/get-collection-sources", "QUERY", {
            namespace: "ulvia",
            collectionId: prepared.collectionId,
            version: prepared.version,
        });
    const original = await sources();
    const remote = new RemoteRepositoryClient(f.origin);
    const release = () =>
        remote.pull({
            kind: "collection",
            publisherId: "ulvia",
            id: prepared.collectionId,
            version: prepared.version,
        });
    const originalRelease = await release();
    expect(JSON.parse(originalRelease.canonicalJson).protocol).toBe("ulvia-collection/v1");
    const verify = async () => {
        expect(await sources()).toEqual(original);
        expect(hash((await release()).canonicalJson)).toBe(hash(originalRelease.canonicalJson));
        const response = await fetch(`${f.origin}/legacy-bloc`);
        expect(response.status).toBe(200);
        expect(await response.text()).toContain("Created through SDK");
    };
    const exports = async () => {
        const path = join(f.root, "system-checkpoint/migration/collection-source-conversions.ndjson");
        const rows = (await readFile(path, "utf8"))
            .trim()
            .split("\n")
            .map((line) => JSON.parse(line));
        expect(rows[0]).toMatchObject({ schema: "ulvia.collection-source-conversion/v1", sources: 1, refused: 0 });
        const row = rows.find((value) => value.releaseDigest === prepared.digest);
        expect(row.conversion).toMatchObject({ valid: true, changed: true, needsNewVersion: true });
        const converted = JSON.parse(row.conversion.sourceJson);
        const files = new Map<string, string>(
            converted.files.map(({ path, content }: { path: string; content: string }) => [path, content]),
        );
        expect(JSON.parse(files.get("definition.json")!).protocol).toBe("ulvia-collection/v2");
        expect(files.get(`${blocDirectory}/initial.html`)).toContain("Created through SDK");
        expect(files.get(`${blocDirectory}/presentation.html`)).toContain("Created through SDK");
        const bloc = JSON.parse(files.get(`${blocDirectory}/definition.json`)!);
        expect(bloc).not.toHaveProperty("defaultExample");
        expect(bloc).not.toHaveProperty("examples");
        expect(bloc.category).toBe("bloc.label");
        await verify();
    };
    return { verify, exports };
}
