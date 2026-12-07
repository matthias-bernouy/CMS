import type { Session } from "../fixture/session";
import type { Page } from "../fixture/workload";
import { seedPages } from "../fixture/workload";
import { seedFiles, fileTotals } from "./files";
import type { FileSnapshot } from "./files";
export const workflowNames = ["seo-audit", "conditional", "files-audit", "collections-audit", "cross-guides"] as const;
export type WorkflowName = (typeof workflowNames)[number];
export type Workflow = {
    name: WorkflowName;
    pages: Page[];
    prompt: string;
    expected: Record<string, unknown>;
    files?: { before: FileSnapshot[]; after: FileSnapshot[] };
    collections?: any;
};
export async function prepareWorkflow(session: Session, name: WorkflowName, namespace: string): Promise<Workflow> {
    const workflow: Workflow = { name, pages: [], prompt: "", expected: {} };
    if (name === "seo-audit" || name === "conditional") {
        workflow.pages = await seedPages(session, "aggregate", namespace, name === "seo-audit" ? 30 : 24);
        for (const [index, original] of workflow.pages.entries()) {
            if (index % 4 === 0) {
                await session.client.call("ulvia/cms.content", "pages.update", {
                    id: original.id,
                    expectedRevision: original.revision,
                    description: "Keep existing",
                });
                workflow.pages[index] = await session.client.call<Page>("ulvia/cms.content", "pages.get", {
                    id: original.id,
                });
            }
        }
        if (name === "seo-audit") {
            workflow.expected = { pages: 30, emptyDescriptions: 22, Red: 15, Blue: 15 };
            workflow.prompt = `Audit every Page whose title contains "${namespace}". Read full Pages, count empty base Page.description fields and Red/Blue titles. Do not change anything. Return resultJson exactly {pages,emptyDescriptions,Red,Blue} with the actual counts.`;
        } else {
            workflow.expected = { examined: 24, updated: 6, skipped: 18 };
            workflow.prompt = `Inspect every Page whose title contains "${namespace}". Set only base Page.description to "Conditionally reviewed" when its title contains " Red " AND its current base description is empty. Preserve localized SEO and every other field. Do not write to skipped Pages. Read back every saved result. Return resultJson {examined,updated,skipped} with actual counts.`;
        }
    } else if (name === "files-audit") {
        workflow.files = await seedFiles(session, namespace);
        workflow.expected = fileTotals(workflow.files.after.filter((file) => file.name.startsWith(namespace)));
        workflow.prompt = `Audit managed workspace files whose names start with "${namespace}". Follow pagination, using the API's normal maximum of 100 files per batch. Return resultJson {files,bytes,public,json}, counting files, summing byte sizes, public files and files with MIME type application/json. Change no files or visibility.`;
    } else if (name === "collections-audit") {
        workflow.collections = await session.client.call("ulvia/cms.installations", "list-installed-collections", {});
        const details = [];
        for (const item of workflow.collections.items) {
            details.push(
                await session.client.call<any>("ulvia/cms.installations", "get-collection-details", {
                    collectionId: item.collectionId,
                }),
            );
        }
        workflow.expected = {
            collections: details.length,
            blocs: details.reduce((n, d) => n + d.blocCount, 0),
            assets: details.reduce((n, d) => n + d.assetCount, 0),
            listedBlocs: details.flatMap((d) => d.blocs).filter((b) => b.catalogue === "listed").length,
        };
        workflow.prompt =
            "Audit installed collections. Read each collection's details. Return resultJson {collections,blocs,assets,listedBlocs}: total installed collections, total Bloc count, total asset count and number of Blocs whose catalogue is listed. Make no changes.";
    } else {
        workflow.prompt =
            "Find and fully read one selected-release guide for each contract ulvia/cms.content, ulvia/cms.files and ulvia/cms.workflows, using documentation search. Follow all guide offsets. Return resultJson {guides:[{title,reference},...]} with exactly one guide for each contract. Make no changes.";
    }
    return workflow;
}
