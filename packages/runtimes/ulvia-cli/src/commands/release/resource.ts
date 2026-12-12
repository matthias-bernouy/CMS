import { SourceApiCatalogue } from "@bernouy/repository/sources/execution";
import { prepareSourceResource } from "./source";
import { LocalSourceReleases } from "@bernouy/repository/sources";
import type { AdmittedSourceRelease, SourceReleaseReader } from "@bernouy/ulvia-sources";
import { admitWorkflowManifest, verifyWorkflowRequirements } from "@bernouy/workflows/manifest";
import type { AdmittedWorkflowManifest } from "@bernouy/workflows/manifest";
import { lstat } from "node:fs/promises";
import { resourceName } from "@bernouy/ulvia-sources/language/protocol";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import type { AdmittedContractRelease } from "@bernouy/ulvia-sources/language";
import type { ReleaseCatalogue } from "@bernouy/repository/contracts/catalogue";
import { admitProviderManifestJson, type AdmittedProviderManifest } from "@bernouy/ulvia-sources/execution";
import type { AdmittedCollectionRelease } from "@bernouy/repository/collections";
import {
    LocalWorkflowReleases,
    LocalArtifactFiles,
    LocalCollectionRepository,
    LocalContractReleases,
    LocalProviderReleases,
    LocalRepositoryYanks,
} from "@bernouy/repository/repository/filesystem";
import { prepareContractSource } from "@bernouy/repository/repository/authoring/build";
import { captureCollectionSources, compileCollectionSources } from "@bernouy/repository/repository/authoring/build";
import { FilesystemRepositorySourceStore } from "@bernouy/repository/repository/sources";
import type { ContentDiagnostic } from "@bernouy/content/page-document";

export type PreparedResource =
    | Readonly<{ kind: "source"; admission: AdmittedSourceRelease }>
    | Readonly<{ kind: "workflow"; admission: AdmittedWorkflowManifest }>
    | Readonly<{ kind: "contract"; admission: AdmittedContractRelease }>
    | Readonly<{ kind: "provider-manifest"; admission: AdmittedProviderManifest }>
    | Readonly<{
          kind: "collection";
          sourceJson: string;
          admission: AdmittedCollectionRelease & { readonly diagnostics?: readonly ContentDiagnostic[] };
      }>;

export async function prepareContractResource(directory: string): Promise<PreparedResource & { kind: "contract" }> {
    const { admission } = await prepareContractSource(directory);
    assertFolder(directory, admission.release.contractId);
    return { kind: "contract", admission };
}

export async function prepareResource(
    directory: string,
    contracts: ReleaseCatalogue,
    sources?: SourceReleaseReader,
    legacyContracts?: ReleaseCatalogue,
): Promise<PreparedResource> {
    const path = join(directory, "definition.json");
    const metadata = await lstat(path);
    if (!metadata.isFile() || metadata.size > 8 * 1024 * 1024) {
        throw new TypeError("Release definition must be a bounded regular file");
    }
    const source = await Bun.file(path).text();
    const definition = JSON.parse(source) as { kind?: unknown };
    if (definition.kind === "source") {
        if (!sources) {
            throw new TypeError("Source preparation requires an explicit source catalogue");
        }
        const resource = await prepareSourceResource(directory, sources);
        assertFolder(directory, resource.admission.release.sourceId);
        return resource;
    }
    if (definition.kind === "contract") {
        return prepareContractResource(directory);
    }
    if (definition.kind === "provider-manifest") {
        const admission = await admitProviderManifestJson(source, legacyContracts ?? contracts);
        assertFolder(directory, admission.manifest.providerId);
        return {
            kind: "provider-manifest",
            admission,
        };
    }
    if (definition.kind === "workflow") {
        const admission = admitWorkflowManifest(source);
        await verifyWorkflowRequirements(admission.manifest, contracts);
        assertFolder(directory, admission.manifest.workflowId);
        return { kind: "workflow", admission };
    }
    if (definition.kind === "collection") {
        const captured = await captureCollectionSources(directory);
        const built = await compileCollectionSources(
            join(tmpdir(), "ulvia-collection-builds"),
            captured.sourceJson,
            captured.assets,
            contracts,
        );
        assertFolder(directory, built.admission.release.collectionId);
        return { kind: "collection", ...built };
    }
    throw new Error("definition.json must declare kind: source, collection, contract, provider-manifest, or workflow");
}

export async function storeResource(
    resource: PreparedResource,
    root: string,
    log: (message: string) => void,
): Promise<void> {
    const files = new LocalArtifactFiles(root);
    const yanks = new LocalRepositoryYanks(root);
    const contracts = new LocalContractReleases(files, yanks);
    let added: boolean;
    if (resource.kind === "source") {
        added = (await new LocalSourceReleases(root).publish(resource.admission)).added;
    } else if (resource.kind === "contract") {
        added = (
            await contracts.publish(resource.admission.canonicalJson, [
                ...(resource.admission.fixtureAssets ?? []),
                ...(resource.admission.documentationAssets ?? []),
            ])
        ).added;
    } else if (resource.kind === "provider-manifest") {
        added = (await new LocalProviderReleases(files, contracts, yanks).release(resource.admission.canonicalJson))
            .added;
    } else if (resource.kind === "workflow") {
        added = (
            await new LocalWorkflowReleases(
                files,
                { catalogue: async () => new SourceApiCatalogue(new LocalSourceReleases(root)) },
                yanks,
            ).publish(resource.admission.canonicalJson)
        ).added;
    } else {
        const { publisherId, collectionId, version } = resource.admission.release;
        added = await new LocalCollectionRepository(root).store(resource.admission, () =>
            new FilesystemRepositorySourceStore(root).put(publisherId, collectionId, version, {
                sourceJson: resource.sourceJson,
                releaseDigest: resource.admission.digest,
            }),
        );
    }
    log(`${added ? "+" : "="} ${resourceCoordinate(resource)} (${resource.admission.digest})`);
    if (resource.kind === "collection") {
        for (const diagnostic of resource.admission.diagnostics ?? []) {
            log(
                `${diagnostic.severity} ${diagnostic.code}: ${diagnostic.message}${diagnostic.relatedResources?.length ? ` (${diagnostic.relatedResources.join(", ")})` : ""}`,
            );
        }
    }
}

export function resourceCoordinate(resource: PreparedResource): string {
    if (resource.kind === "source") {
        return `source ${resource.admission.release.sourceId}@${resource.admission.release.version}`;
    }
    if (resource.kind === "provider-manifest") {
        const { providerId, version } = resource.admission.manifest;
        return `provider ${providerId}@${version}`;
    }
    if (resource.kind === "workflow") {
        return `workflow ${resource.admission.manifest.workflowId}@${resource.admission.manifest.version}`;
    }
    if (resource.kind === "contract") {
        const { contractId, version } = resource.admission.release;
        return `contract ${contractId}@${version}`;
    }
    const { collectionId, version } = resource.admission.release;
    return `collection ${collectionId}@${version}`;
}

function assertFolder(directory: string, id: string): void {
    if (basename(directory) !== resourceName(id)) {
        throw new Error(`Resource folder ${basename(directory)} does not match definition ID ${id}`);
    }
}
