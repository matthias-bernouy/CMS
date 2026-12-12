import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LocalSourceReleases } from "@bernouy/repository/sources";
import { admitSourceRelease } from "@bernouy/ulvia-sources";
import { distributionRoot } from "../../../infra/distribution/options";
import { fileHash } from "../../../infra/distribution/files";
import { completeReceipt } from "../../../infra/distribution/receipt";
import type { ImageArtifact } from "../../../infra/images/inspection";

export async function distributionFixture(version = "1.2.3") {
    const root = await mkdtemp(join(tmpdir(), "ulvia-distribution-"));
    const destination = distributionRoot(root, version);
    const revision = "f".repeat(40);
    const images: ImageArtifact[] = ["edge", "provider"].map((component) => ({
        component: component as "edge" | "provider",
        reference: `docker.io/cyaxis/ulvia-${component}:${version}`,
        id: `sha256:${(component === "edge" ? "a" : "b").repeat(64)}`,
    }));
    await mkdir(join(destination, "cli"), { recursive: true });
    const archive = `cyaxis-ulvia-${version}.tgz`;
    await writeFile(join(destination, "cli", archive), "Exact built archive fixture");
    await writeFile(
        join(destination, "cli", `cyaxis-ulvia-${version}.json`),
        JSON.stringify({
            package: "@cyaxis/ulvia",
            version,
            stackVersion: version,
            revision,
            archive,
            sha256: await fileHash(join(destination, "cli", archive)),
        }),
    );
    await mkdir(join(destination, "sdk"), { recursive: true });
    await mkdir(join(destination, "plugins"), { recursive: true });
    const sdkArchive = join(destination, "sdk", `cyaxis-ulvia-sdk-${version}.tgz`);
    const pluginArchive = join(destination, "plugins", `ulvia-sdk-${version}.tar.gz`);
    await writeFile(sdkArchive, `Exact built SDK archive ${version}`);
    await writeFile(pluginArchive, `Exact built plugin archive ${version}`);
    const repository = join(destination, "repository");
    await mkdir(repository);
    await new LocalSourceReleases(repository).publish(
        await admitSourceRelease(
            {
                kind: "source",
                protocol: "ulvia-source/v1",
                schemaDialect: "ulvia-schema/v1",
                sourceId: "example/simple",
                hostname: "simple.example.cluster",
                publishedAt: "2026-12-12T00:00:00Z",
                requires: [],
                version: "1.0.0",
                publisherId: "example",
                name: "Simple",
                capabilities: [
                    {
                        id: "ping",
                        access: "public",
                        behavior: { sensitive: false, effect: "query", execution: "sync" },
                        input: { type: "object", properties: {}, required: [] },
                        output: { type: "null" },
                        errors: [],
                        bindings: [
                            {
                                id: "http",
                                transport: "http",
                                method: "GET",
                                path: "/ping",
                                response: { successStatuses: [204], contentTypes: [], errorStatuses: {} },
                            },
                        ],
                    },
                ],
            },
            { get: async () => null },
        ),
    );
    const receipt = await completeReceipt(destination, version, revision, images);
    return {
        root,
        destination,
        version,
        revision,
        images,
        receipt,
        archive: join(destination, "cli", archive),
        sdkArchive,
        pluginArchive,
        close: () => rm(root, { recursive: true, force: true }),
    };
}
