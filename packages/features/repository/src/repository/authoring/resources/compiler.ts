import { admitWorkflowManifest, verifyWorkflowRequirements } from "@bernouy/workflows/manifest";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { PublicationEnvelope } from "../../publication/types";
import type { CollectionPublisher } from "../CollectionAuthoring";
import type { AuthoringHost } from "../preparations/prepare";
import { prepareSourceBundle } from "./source/source";
import { sourcePreparationEvidence } from "./dependencies/requirements";
import { preparationCatalogue } from "./dependencies/catalogue";

export type AuthoredArtifactKind = "source" | "workflow";
export interface PreparedArtifact extends PublicationEnvelope {
    readonly kind: AuthoredArtifactKind;
    readonly digest: string;
    readonly publisherId: string;
    readonly id: string;
    readonly version: string;
}

export async function compileArtifact(
    host: AuthoringHost,
    publisher: CollectionPublisher,
    kind: AuthoredArtifactKind,
    directory: string,
): Promise<PreparedArtifact> {
    const catalogue = preparationCatalogue(host.contracts, publisher);
    if (kind === "workflow") {
        const admission = admitWorkflowManifest(await readFile(join(directory, "definition.json"), "utf8"));
        await verifyWorkflowRequirements(admission.manifest, catalogue);
        return {
            kind,
            digest: admission.digest,
            canonicalJson: admission.canonicalJson,
            publisherId: admission.manifest.publisherId,
            id: admission.manifest.workflowId,
            version: admission.manifest.version,
            assets: [],
        };
    }
    const evidence = sourcePreparationEvidence(host.sources, publisher);
    const { admission } = await prepareSourceBundle(directory, evidence.reader);
    await evidence.verify(admission);
    return {
        kind,
        digest: admission.digest,
        canonicalJson: admission.canonicalJson,
        publisherId: admission.release.publisherId,
        id: admission.release.sourceId,
        version: admission.release.version,
        assets: [...(admission.fixtureAssets ?? []), ...(admission.documentationAssets ?? [])],
    };
}
