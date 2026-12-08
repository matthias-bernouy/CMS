import { formSubmissionEmail, accountCreatedEmail, accountWelcomeEmail } from "@bernouy/official-workflows";
import { compileWorkflow } from "@bernouy/ulvia-sdk/build";
import { verifyWorkflowRequirements } from "@bernouy/workflows/manifest";
import { InMemoryReleaseCatalogue, publishContractSet } from "@bernouy/repository/contracts/catalogue";
import {
    compileOfficialFeatures,
    compileOfficialManifest,
    prepareOfficialRetirements,
} from "@bernouy/ulvia-provider/build";
import type { PreparedResource } from "../commands/release/resource";
import { assertOfficialEvolution } from "./evolution";

/** One SDK inventory generates official contracts and Provider claims without authored repository scans. */
export async function prepareOfficialResources(): Promise<readonly PreparedResource[]> {
    const catalogue = new InMemoryReleaseCatalogue();
    const features = await compileOfficialFeatures();
    const contracts = [...(await prepareOfficialRetirements(features.contracts)), ...features.contracts];
    await assertOfficialEvolution(contracts);
    const ordered = await publishContractSet(catalogue, contracts);
    const resources: PreparedResource[] = ordered.map((admission) => ({ kind: "contract", admission }));
    resources.push({ kind: "provider-manifest", admission: await compileOfficialManifest(catalogue, features) });
    for (const definition of [formSubmissionEmail, accountCreatedEmail, accountWelcomeEmail]) {
        const workflow = compileWorkflow(definition);
        await verifyWorkflowRequirements(workflow.manifest, catalogue);
        resources.push({ kind: "workflow", admission: workflow });
    }
    return resources;
}
