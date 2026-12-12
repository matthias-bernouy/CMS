import {
    compileOfficialFeatures,
    compileOfficialManifest,
    compileOfficialSources,
} from "@bernouy/ulvia-provider/build";
import { createSourceImplementationArtifact } from "@bernouy/ulvia-sdk/build";
import type { SourceImplementationArtifact } from "@bernouy/ulvia-sdk/build";
import { InMemoryReleaseCatalogue, publishContractSet } from "@bernouy/repository/contracts/catalogue";
import { prepareOfficialResources } from "./resources";
import { resourceName } from "@bernouy/ulvia-sources/language/protocol";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { bootstrapOfficialRepository } from "../commands/bootstrap";

export type OfficialBootstrapArtifacts = Readonly<{
    runtimeArtifact: SourceImplementationArtifact;
    sources: Readonly<Record<string, string>>;
    sourceAssets: readonly { sourceId: string; id: string; bytes: Uint8Array }[];
    workflows: Readonly<Record<string, string>>;
    executionHost: string;
    executionHostDigest: string;
}>;

export async function buildOfficialBootstrapArtifacts(): Promise<OfficialBootstrapArtifacts> {
    const resources = await prepareOfficialResources();
    const features = await compileOfficialFeatures();
    const catalogue = new InMemoryReleaseCatalogue();
    await publishContractSet(catalogue, features.contracts);
    const host = await compileOfficialManifest(catalogue, features);
    const sources: Record<string, string> = {};
    const workflows: Record<string, string> = {};
    const sourceAssets: { sourceId: string; id: string; bytes: Uint8Array }[] = [];
    for (const resource of resources) {
        if (resource.kind === "source") {
            const { admission } = resource;
            sources[admission.release.sourceId] = admission.canonicalJson;
            for (const asset of [...(admission.documentationAssets ?? []), ...(admission.fixtureAssets ?? [])]) {
                sourceAssets.push({
                    sourceId: admission.release.sourceId,
                    id: asset.id,
                    bytes: new Uint8Array(await asset.bytes.arrayBuffer()),
                });
            }
        } else if (resource.kind === "workflow") {
            workflows[resource.admission.manifest.workflowId] = resource.admission.canonicalJson;
        }
    }
    return {
        runtimeArtifact: await createSourceImplementationArtifact(features, await compileOfficialSources()),
        sources,
        workflows,
        sourceAssets,
        executionHost: host.canonicalJson,
        executionHostDigest: host.digest,
    };
}

export async function writeOfficialBootstrapArtifacts(
    root = resolve(import.meta.dir, "../../dist/bootstrap"),
    artifacts: OfficialBootstrapArtifacts | undefined = undefined,
): Promise<void> {
    artifacts ??= await buildOfficialBootstrapArtifacts();
    await rm(root, { recursive: true, force: true });
    const sources: string[] = [];
    for (const [id, bytes] of Object.entries(artifacts.sources)) {
        const path = `sources/${resourceName(id)}/definition.json`;
        sources.push(path);
        await writeArtifact(root, path, bytes);
    }
    for (const asset of artifacts.sourceAssets) {
        await writeBytes(root, `sources/${resourceName(asset.sourceId)}/${asset.id}`, asset.bytes);
    }
    const workflows: string[] = [];
    for (const [id, bytes] of Object.entries(artifacts.workflows)) {
        const path = `workflows/${resourceName(id)}/definition.json`;
        workflows.push(path);
        await writeArtifact(root, path, bytes);
    }
    const executionHost = "execution-host.json";
    await writeArtifact(root, executionHost, artifacts.executionHost);
    await writeArtifact(root, "index.json", JSON.stringify({ sources, workflows, executionHost }, null, 4));
    await writeArtifact(root, "feature-runtime.json", JSON.stringify(artifacts.runtimeArtifact, null, 4));
    await bootstrapOfficialRepository(join(root, "repository"), root);
    await writeArtifact(root, "repository/execution-host.json", artifacts.executionHost);
}

async function writeArtifact(root: string, path: string, bytes: string): Promise<void> {
    const target = join(root, path);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, `${bytes}\n`);
}
async function writeBytes(root: string, path: string, bytes: Uint8Array): Promise<void> {
    const target = join(root, path);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, bytes);
}
if (import.meta.main) {
    if (Bun.argv.length > 2) {
        throw new Error("Usage: generate:bootstrap");
    }
    await writeOfficialBootstrapArtifacts();
}
