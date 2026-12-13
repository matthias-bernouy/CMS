import { resourceName } from "@bernouy/ulvia-sources/language/protocol";
import { expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { buildOfficialBootstrapArtifacts, writeOfficialBootstrapArtifacts } from "../../../src/bootstrap/generate";
import {
    FilesystemCollectionRepository,
    FilesystemProviderRepository,
    LocalArtifactFiles,
    LocalContractReleases,
    LocalWorkflowReleases,
} from "@bernouy/repository/repository/filesystem";

let compiled: ReturnType<typeof buildOfficialBootstrapArtifacts> | undefined;
function officialArtifacts() {
    compiled ??= buildOfficialBootstrapArtifacts();
    return compiled;
}

test("regenerating bootstrap preserves declarations at the configured TypeScript output location", async () => {
    const root = await mkdtemp(join(tmpdir(), "ulvia-bootstrap-declarations-"));
    const configuration = await Bun.file(new URL("../../../tsconfig.json", import.meta.url)).json();
    const declaration = join(root, configuration.compilerOptions.outDir, "bootstrap/generate.d.ts");
    const bytes = "export declare function generate(): Promise<void>;\n";
    try {
        await mkdir(dirname(declaration), { recursive: true });
        await writeFile(declaration, bytes);
        for (let attempt = 0; attempt < 2; attempt++) {
            await writeOfficialBootstrapArtifacts(join(root, "dist/bootstrap"), await officialArtifacts());
            expect(await readFile(declaration, "utf8")).toBe(bytes);
        }
    } finally {
        await rm(root, { recursive: true, force: true });
    }
}, 45_000);

test("SDK bootstrap retains the exact system APIs without a collection index", async () => {
    const artifacts = await buildOfficialBootstrapArtifacts();
    expect(Object.keys(artifacts.sources)).toHaveLength(25);
    const root = await mkdtemp(join(tmpdir(), "ulvia-bootstrap-core-"));
    try {
        await writeOfficialBootstrapArtifacts(root, artifacts);
        expect((await Bun.file(join(root, "index.json")).json()).collections).toBeUndefined();
        const repository = join(root, "repository");
        expect(await new FilesystemCollectionRepository("core", repository).list()).toEqual([]);
        const providers = new FilesystemProviderRepository("core", repository);
        expect(await providers.list("contract")).toHaveLength(25);
        expect(await providers.list("provider-manifest")).toHaveLength(23);
        const files = new LocalArtifactFiles(repository);
        const workflows = new LocalWorkflowReleases(files, new LocalContractReleases(files));
        const rows = await workflows.listMetadata();
        expect(rows).toHaveLength(3);
        expect(rows.map((row) => row.manifest.workflowId).sort()).toEqual([
            "ulvia/account-created-email",
            "ulvia/account-welcome-email",
            "ulvia/form-submission-email",
        ]);
        expect(Object.keys(artifacts.workflows).sort()).toEqual([
            "ulvia/account-created-email",
            "ulvia/account-welcome-email",
            "ulvia/form-submission-email",
        ]);
    } finally {
        await rm(root, { recursive: true, force: true });
    }
}, 45_000);

test("the compiled official snapshot retains exact release and asset bytes through filesystem admission", async () => {
    const artifacts = await officialArtifacts();
    const root = await mkdtemp(join(tmpdir(), "ulvia-bootstrap-build-"));
    try {
        await writeOfficialBootstrapArtifacts(root, artifacts);
        for (const [id, bytes] of Object.entries(artifacts.sources)) {
            const segments = ["sources", resourceName(id)];
            expect((await readFile(join(root, ...segments, "definition.json"), "utf8")).trim()).toBe(bytes);
        }
        for (const asset of artifacts.sourceAssets) {
            const segments = ["sources", resourceName(asset.sourceId)];
            expect((await readFile(join(root, ...segments, asset.id))).equals(Buffer.from(asset.bytes))).toBe(true);
        }
        expect((await readFile(join(root, "execution-host.json"), "utf8")).trim()).toBe(artifacts.executionHost);
    } finally {
        await rm(root, { recursive: true, force: true });
    }
}, 15_000);

test("agent Sources ship their documentation and exact executable pins without legacy aliases", async () => {
    const build = await officialArtifacts();
    expect(build.sources["ulvia/cms.agents"]).toBeUndefined();
    expect(build.sources["ulvia/browser"]).toBeUndefined();
    const ids = ["ulvia/agents", "ulvia/agents.operator", "ulvia/llm", "ulvia/sandbox"];
    for (const id of ids) {
        const bytes = build.sources[id]!;
        const source = JSON.parse(bytes);
        expect(source).toMatchObject({ kind: "source", protocol: "ulvia-source/v1", sourceId: id });
        expect(source.documentation.length).toBeGreaterThan(0);
        const assets = build.sourceAssets.filter((asset) => asset.sourceId === id);
        for (const document of source.documentation) {
            expect(
                assets.some(
                    (asset) =>
                        "sha256:" + new Bun.CryptoHasher("sha256").update(asset.bytes).digest("hex") ===
                        document.digest,
                ),
            ).toBe(true);
        }
        const claim = build.runtimeArtifact.implementations.find((item) => item.sourceId === id)!;
        expect(claim.version).toBe(source.version);
        expect(claim.sourceDigest).toBe("sha256:" + new Bun.CryptoHasher("sha256").update(bytes).digest("hex"));
        expect(claim.apiDigest).not.toBe(claim.sourceDigest);
    }
    const agent = JSON.parse(build.sources["ulvia/agents"]!);
    expect(agent.delegation.sources).toEqual(["runs.create", "runs.start"]);
    const required = agent.requires.filter((r: { optional: boolean }) => !r.optional);
    const expected = ["ulvia/llm", "ulvia/sandbox"].flatMap((id) =>
        JSON.parse(build.sources[id]!).capabilities.map((c: { id: string }) => [id, c.id]),
    );
    expect(
        required.map((r: { sourceId: string; capabilityId: string }) => [r.sourceId, r.capabilityId]).sort(),
    ).toEqual(expected.sort());
}, 45000);
