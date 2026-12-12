import { admitWorkflowManifest, verifyWorkflowRequirements } from "@bernouy/workflows/manifest";
import type { ContractReleaseReader } from "@bernouy/ulvia-sources/language/catalogue";
import { encodePublicationUpload } from "@bernouy/repository/repository/publication";
import { authoredFixture } from "../../../fixtures/authored";
import type { ContractParentReference } from "@bernouy/ulvia-sources/language";

/** A discovery fixture admits a real Workflow and verifies its capability requirements. */
export async function publicationWorkflow(
    namespace: string,
    implementation: ContractParentReference,
    catalogue: ContractReleaseReader,
    options: Readonly<{ suffix: string; version: string; name: string }>,
) {
    const source = authoredFixture("workflow", namespace, implementation, options.suffix);
    const files = JSON.parse(source.sourceJson).files as { path: string; content: string }[];
    const definition = files.find((file) => file.path === "definition.json")!;
    definition.content = JSON.stringify({
        ...JSON.parse(definition.content),
        name: options.name,
        version: options.version,
    });
    const admission = admitWorkflowManifest(definition.content);
    await verifyWorkflowRequirements(admission.manifest, catalogue);
    return {
        ...source,
        version: options.version,
        canonicalJson: admission.canonicalJson,
        digest: admission.digest,
        sourceJson: JSON.stringify({ files }),
        manifest: encodePublicationUpload({
            kind: "workflow",
            canonicalJson: admission.canonicalJson,
            assets: [],
        }),
        assets: [],
        release: admission.manifest,
    };
}
