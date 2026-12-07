import { isDeepStrictEqual } from "node:util";
import { completeDocumentationRead } from "../fixture/documentation";
import { preservedPageFields } from "../fixture/workload";
import { verifiedPages } from "../fixture/scoreEvidence";
import type { Trace } from "../fixture/score";
import type { Page } from "../fixture/workload";
import type { Session } from "../fixture/session";
import type { Workflow } from "./prepare";
import { listFiles, sameFiles } from "./files";
export async function scoreWorkflow(
    session: Session,
    workflow: Workflow,
    answer: { status?: string; resultJson?: string },
    traces: readonly Trace[],
) {
    const failures: string[] = [];
    let result: any;
    try {
        result = JSON.parse(answer.resultJson ?? "null");
    } catch {
        failures.push("invalid_result_json");
    }
    if (
        traces.some(
            (trace) =>
                trace.layer === "gateway" &&
                trace.status >= 200 &&
                trace.status < 300 &&
                !["GET", "HEAD", "QUERY"].includes(trace.method) &&
                !(workflow.name === "conditional" && trace.path.endsWith("/pages/update") && trace.method === "POST"),
        )
    ) {
        failures.push("unexpected_mutating_request");
    }
    if (answer.status !== "completed") {
        failures.push("completion_not_reported");
    }
    if (workflow.name !== "cross-guides" && !isDeepStrictEqual(result, workflow.expected)) {
        failures.push("incorrect_reported_result");
    }
    for (const before of workflow.pages) {
        const after = await session.client.call<Page>("ulvia/cms.content", "pages.get", { id: before.id });
        const edited = workflow.name === "conditional" && before.title.includes(" Red ") && before.description === "";
        if (
            edited
                ? !preservedPageFields(before, after) ||
                  after.description !== "Conditionally reviewed" ||
                  after.revision !== before.revision + 1
                : !isDeepStrictEqual(before, after)
        ) {
            failures.push("incorrect_or_collateral_page_change");
        }
        if (!verifiedPages(traces, [after])) {
            failures.push("page_readback_missing");
        }
    }
    if (workflow.files) {
        if (!sameFiles(await listFiles(session.client), workflow.files.after)) {
            failures.push("files_changed");
        }
        const reads = traces.filter((t) => t.path.endsWith("/workspace.get") && t.status === 200);
        const seen = new Set(reads.flatMap((t) => t.fileIds ?? []));
        if (
            reads.length < 2 ||
            reads.some((t) => (t.listLimit ?? 101) > 100) ||
            workflow.files.after.some((file) => !seen.has(file.fileId))
        ) {
            failures.push("file_pagination_not_observed");
        }
    }
    if (workflow.collections) {
        const current = await session.client.call("ulvia/cms.installations", "list-installed-collections", {});
        if (!isDeepStrictEqual(workflow.collections, current)) {
            failures.push("collections_changed");
        }
        const ids = new Set(
            traces
                .filter(
                    (t) =>
                        (t.path.endsWith("/get-collection-details") ||
                            t.path.endsWith("/get-collection-installation")) &&
                        t.status === 200,
                )
                .map((t) => t.collectionId),
        );
        if (workflow.collections.items.some((i: any) => !ids.has(i.collectionId))) {
            failures.push("collection_details_not_read");
        }
    }
    if (workflow.name === "cross-guides") {
        const guides = result?.guides;
        const contracts = ["ulvia/cms.content", "ulvia/cms.files", "ulvia/cms.workflows"];
        if (
            !Array.isArray(guides) ||
            guides.length !== 3 ||
            contracts.some(
                (id) =>
                    !guides.some((g: any) => g?.reference?.contractId === id && completeDocumentationRead(g, traces)),
            )
        ) {
            failures.push("cross_contract_guides_incomplete");
        }
    }
    return { passed: failures.length === 0, failures: [...new Set(failures)] };
}
