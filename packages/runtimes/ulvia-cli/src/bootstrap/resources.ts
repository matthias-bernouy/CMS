import { formSubmissionEmail, accountCreatedEmail, accountWelcomeEmail } from "@bernouy/official-workflows";
import { compileWorkflow } from "@bernouy/ulvia-sdk/build";
import { verifyWorkflowRequirements } from "@bernouy/workflows/manifest";
import { InMemoryReleaseCatalogue } from "@bernouy/repository/contracts/catalogue";
import { InMemorySourceCatalogue, planSourcePublications } from "@bernouy/repository/sources";
import { sourceExecutionProjection } from "@bernouy/ulvia-sources/execution";
import { compileOfficialSources } from "@bernouy/ulvia-provider/build";
import type { PreparedResource } from "../commands/release/resource";

/** One SDK inventory publishes source releases; API projections are private execution data. */
export async function prepareOfficialResources(): Promise<readonly PreparedResource[]> {
    const sources = await planSourcePublications(new InMemorySourceCatalogue(), await compileOfficialSources());
    const catalogue = new InMemoryReleaseCatalogue();
    const resources: PreparedResource[] = [];
    for (const source of sources) {
        const api = (await sourceExecutionProjection(source)).api;
        await catalogue.restore(api.canonicalJson, api.digest, source.release.publishedAt);
        resources.push({ kind: "source", admission: source });
    }
    for (const definition of [formSubmissionEmail, accountCreatedEmail, accountWelcomeEmail]) {
        const workflow = compileWorkflow(definition);
        await verifyWorkflowRequirements(workflow.manifest, catalogue);
        resources.push({ kind: "workflow", admission: workflow });
    }
    return resources;
}
