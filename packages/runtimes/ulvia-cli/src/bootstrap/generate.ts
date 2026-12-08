import { compileOfficialFeatures } from "@bernouy/ulvia-provider/build";
import { createImplementationArtifact } from "@bernouy/ulvia-sdk/build";
import type { ImplementationArtifact } from "@bernouy/ulvia-sdk/build";
import { prepareOfficialResources } from "./resources";
import { resourceName } from "@bernouy/ulvia-contracts/protocol";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { bootstrapOfficialRepository } from "../commands/bootstrap";

export type OfficialBootstrapArtifacts = Readonly<{
    runtimeArtifact: ImplementationArtifact;
    contracts: Readonly<Record<string, string>>;
    retirements: readonly string[];
    contractAssets: readonly { contractId: string; id: string; bytes: Uint8Array }[];
    workflows: Readonly<Record<string, string>>;
    provider: string;
    providerDigest: string;
}>;

export async function buildOfficialBootstrapArtifacts(): Promise<OfficialBootstrapArtifacts> {
    const resources = await prepareOfficialResources();
    const contracts: Record<string, string> = {};
    const retirements: string[] = [];
    const features = await compileOfficialFeatures();
    const current = new Set(features.contracts.map(({ digest }) => digest));
    const workflows: Record<string, string> = {};
    const contractAssets: { contractId: string; id: string; bytes: Uint8Array }[] = [];
    const provider = resources.find((resource) => resource.kind === "provider-manifest")!.admission;
    for (const resource of resources) {
        if (resource.kind === "workflow") {
            workflows[resource.admission.manifest.workflowId] = resource.admission.canonicalJson;
        }
        if (resource.kind === "contract") {
            const { admission } = resource;
            if (!current.has(admission.digest)) {
                retirements.push(admission.canonicalJson);
                continue;
            }
            contracts[admission.release.contractId] = admission.canonicalJson;
            for (const asset of [...(admission.documentationAssets ?? []), ...(admission.fixtureAssets ?? [])]) {
                contractAssets.push({
                    contractId: admission.release.contractId,
                    id: asset.id,
                    bytes: new Uint8Array(await asset.bytes.arrayBuffer()),
                });
            }
        }
    }

    return {
        runtimeArtifact: createImplementationArtifact(features),
        contracts,
        retirements,
        workflows,
        contractAssets,
        provider: provider.canonicalJson,
        providerDigest: provider.digest,
    };
}

export async function writeOfficialBootstrapArtifacts(
    root = resolve(import.meta.dir, "../../dist/bootstrap"),
    artifacts: OfficialBootstrapArtifacts | undefined = undefined,
): Promise<void> {
    artifacts ??= await buildOfficialBootstrapArtifacts();
    await rm(root, { recursive: true, force: true });
    const contractPaths: string[] = [];
    for (const bytes of artifacts.retirements) {
        const release = JSON.parse(bytes);
        const path = `contracts/retirement-${resourceName(release.contractId)}-${release.version}/definition.json`;
        contractPaths.push(path);
        await writeArtifact(root, path, bytes);
    }
    for (const [id, bytes] of Object.entries(artifacts.contracts)) {
        const path = id.startsWith("ulvia/cms.")
            ? `contracts/cms/${resourceName(id)}/definition.json`
            : `contracts/${resourceName(id)}/definition.json`;
        contractPaths.push(path);
        await writeArtifact(root, path, bytes);
    }
    for (const asset of artifacts.contractAssets) {
        const contractRoot = asset.contractId.startsWith("ulvia/cms.")
            ? `contracts/cms/${resourceName(asset.contractId)}`
            : `contracts/${resourceName(asset.contractId)}`;
        await writeBytes(root, `${contractRoot}/${asset.id}`, asset.bytes);
    }
    const workflowPaths: string[] = [];
    for (const [id, bytes] of Object.entries(artifacts.workflows)) {
        const path = `workflows/${resourceName(id)}/definition.json`;
        workflowPaths.push(path);
        await writeArtifact(root, path, bytes);
    }
    const provider = "providers/primary-provider/definition.json";
    await writeArtifact(root, provider, artifacts.provider);
    await writeFile(
        join(root, "index.json"),
        `${JSON.stringify({ contracts: contractPaths, workflows: workflowPaths, provider }, null, 4)}\n`,
    );
    await writeArtifact(root, "feature-runtime.json", JSON.stringify(artifacts.runtimeArtifact, null, 4));
    await bootstrapOfficialRepository(join(root, "repository"), root);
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
