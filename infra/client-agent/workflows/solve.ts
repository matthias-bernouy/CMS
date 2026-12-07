import type { UlviaClient } from "@bernouy/ulvia-client";
import type { Page } from "../fixture/workload";
import { fileTotals } from "./files";
import type { FileSnapshot } from "./files";
import type { WorkflowName } from "./prepare";
/** Deterministic native fixture check, never passed to the timed model. */
export async function solveWorkflow(client: UlviaClient, name: WorkflowName, namespace: string) {
    if (name === "seo-audit" || name === "conditional") {
        const pages: Page[] = [];
        let cursor: string | undefined;
        do {
            const list = await client.call<{ items: Page[]; nextCursor?: string }>("ulvia/cms.content", "pages.list", {
                query: namespace,
                limit: 100,
                ...(cursor ? { cursor } : {}),
            });
            for (const item of list.items) {
                pages.push(await client.call<Page>("ulvia/cms.content", "pages.get", { id: item.id }));
            }
            cursor = list.nextCursor;
        } while (cursor);
        if (name === "seo-audit") {
            return {
                pages: pages.length,
                emptyDescriptions: pages.filter((p) => p.description === "").length,
                Red: pages.filter((p) => p.title.includes(" Red ")).length,
                Blue: pages.filter((p) => p.title.includes(" Blue ")).length,
            };
        }
        let updated = 0;
        for (const page of pages) {
            if (page.title.includes(" Red ") && page.description === "") {
                await client.call("ulvia/cms.content", "pages.update", {
                    id: page.id,
                    expectedRevision: page.revision,
                    description: "Conditionally reviewed",
                });
                await client.call("ulvia/cms.content", "pages.get", { id: page.id });
                updated++;
            }
        }
        return { examined: pages.length, updated, skipped: pages.length - updated };
    }
    if (name === "files-audit") {
        const files: FileSnapshot[] = [];
        for (let offset = 0; offset < 1000; offset += 100) {
            const page = await client.call<{ items: FileSnapshot[] }>("ulvia/cms.files", "workspace.get", {
                limit: 100,
                offset,
            });
            files.push(...page.items);
            if (page.items.length < 100) {
                break;
            }
        }
        return fileTotals(files.filter((file) => file.name.startsWith(namespace)));
    }
    if (name === "collections-audit") {
        const list = await client.call<{ items: { collectionId: string }[] }>(
            "ulvia/cms.installations",
            "list-installed-collections",
            {},
        );
        const details = [];
        for (const item of list.items) {
            details.push(
                await client.call<any>("ulvia/cms.installations", "get-collection-details", {
                    collectionId: item.collectionId,
                }),
            );
        }
        return {
            collections: details.length,
            blocs: details.reduce((n, d) => n + d.blocCount, 0),
            assets: details.reduce((n, d) => n + d.assetCount, 0),
            listedBlocs: details.flatMap((d) => d.blocs).filter((b) => b.catalogue === "listed").length,
        };
    }
    const guides = [];
    for (const [contractId, query] of [
        ["ulvia/cms.content", "create publish page"],
        ["ulvia/cms.files", "upload files"],
        ["ulvia/cms.workflows", "workflow definitions"],
    ]) {
        const search: any = await client.searchDocumentation({ contractId, query });
        const reference = search.results[0]?.reference;
        if (!reference) {
            throw new Error(`Missing guide for ${contractId}`);
        }
        let offset: number | null = 0;
        let guide: any;
        do {
            guide = await client.readDocumentation({ reference, offset });
            offset = guide.nextOffset;
        } while (offset !== null);
        guides.push({ title: guide.title, reference: guide.reference });
    }
    return { guides };
}
