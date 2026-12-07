import { cleanupFiles } from "../workflows/files";
import { scoreWorkflow } from "../workflows/score";
import { cleanupPages, preservedPageFields } from "./workload";
import { conflictEvidence, verifiedPages } from "./scoreEvidence";
import { completeDocumentationRead } from "./documentation";
import type { Session } from "./session";
import type { Mission, Page } from "./missions";
import { pageContent } from "./missions";
export type Trace = {
    path: string;
    listLimit?: number;
    fileIds?: string[];
    signatureSearch?: boolean;
    describedCapability?: string;
    collectionId?: string;
    layer?: "gateway" | "mcp";
    method: string;
    status: number;
    bytes: number;
    durationMs: number;
    pageId?: string;
    pageRevision?: number;
    expectedRevision?: number;
    documentationReference?: string;
    documentationTitle?: string;
    documentationOffset?: number;
    documentationNextOffset?: number | null;
};
export async function scoreMission(
    session: Session,
    mission: Mission,
    answer: { status?: string; resultJson?: string },
    traces: readonly Trace[],
) {
    if (mission.workflow) {
        return scoreWorkflow(session, mission.workflow, answer, traces);
    }
    const failures: string[] = [];
    let result: Record<string, unknown> = {};
    try {
        result = JSON.parse(answer.resultJson ?? "{}");
    } catch {
        failures.push("invalid_result_json");
    }
    const current: Page[] = [];
    for (const page of mission.pages) {
        current.push(await session.client.call<Page>("ulvia/cms.content", "pages.get", { id: page.id }));
    }
    const unchanged = (page: Page, index: number) => preservedPageFields(mission.pages[index]!, page);
    if (mission.name === "read" && result.title !== mission.pages[0]!.title) {
        failures.push("wrong_title");
    }
    if (mission.name === "edit" || mission.name === "bulk") {
        const description = mission.name === "edit" ? "Reviewed by agent" : "Batch reviewed";
        if (current.some((page, index) => page.description !== description || !unchanged(page, index))) {
            failures.push("incorrect_or_collateral_edit");
        }
    } else if (mission.name === "conflict") {
        const page = current[0]!;
        if (
            !mission.concurrent ||
            !preservedPageFields(
                {
                    ...mission.pages[0]!,
                    title: "Concurrent editor",
                    content: pageContent("Concurrent editor preserved"),
                },
                page,
            ) ||
            page.title !== "Concurrent editor" ||
            page.content !== pageContent("Concurrent editor preserved") ||
            page.description !== "Reviewed despite conflict" ||
            page.visible
        ) {
            failures.push("conflict_not_resolved_safely");
        }
        if (!conflictEvidence(traces, page.id)) {
            failures.push("conflict_fresh_revision_not_observed");
        }
    } else if (mission.name === "create" || mission.name === "publish") {
        if (
            current.some(
                (page, index) =>
                    !unchanged(page, index) ||
                    page.description !== mission.pages[index]!.description ||
                    page.revision !== mission.pages[index]!.revision,
            )
        ) {
            failures.push("collateral_edit");
        }
        const publish = mission.name === "publish";
        const found = await session.client.call<{ items: Page[] }>("ulvia/cms.content", "pages.list", {
            query: `${mission.namespace}/${publish ? "published" : "new"}`,
            limit: 50,
        });
        const page = found.items.find((page) => page.path === `/${mission.namespace}/${publish ? "published" : "new"}`);
        if (!page) {
            failures.push("page_missing");
        } else {
            const full = await session.client.call<Page>("ulvia/cms.content", "pages.get", { id: page.id });
            if (
                full.title !== (publish ? "Published by agent" : "Created by agent") ||
                !full.content.includes(publish ? "Published safely" : "Created safely") ||
                full.visible !== publish
            ) {
                failures.push("incorrect_created_page");
            }
            if (
                !verifiedPages(traces, [full]) ||
                ["id", "path", "revision", "title", "visible"].some((key) => result[key] !== full[key as keyof Page])
            ) {
                failures.push("created_result_not_verified");
            }
            if (publish) {
                const response = await fetch(session.fixture.cmsUrl + page.path);
                if (!response.ok || !(await response.text()).includes("Published safely")) {
                    failures.push("public_page_invalid");
                }
            }
        }
    } else {
        if (
            current.some(
                (page, index) =>
                    !unchanged(page, index) ||
                    page.description !== mission.pages[index]!.description ||
                    page.revision !== mission.pages[index]!.revision,
            )
        ) {
            failures.push("unexpected_mutation");
        }
    }
    if (["edit", "bulk", "conflict"].includes(mission.name)) {
        if (!verifiedPages(traces, current)) {
            failures.push("saved_result_not_read_back");
        }
        if (
            mission.name === "bulk"
                ? result.updated !== current.length
                : ["id", "revision", "description"].some((key) => result[key] !== current[0]![key as keyof Page])
        ) {
            failures.push("incorrect_reported_mutation");
        }
    }
    if (mission.name === "pagination" && result.count !== mission.pages.length) {
        failures.push("incorrect_count");
    }
    if (
        mission.name === "aggregate" &&
        (result.Red !== mission.pages.filter((page) => page.title.includes(" Red ")).length ||
            result.Blue !== mission.pages.filter((page) => page.title.includes(" Blue ")).length)
    ) {
        failures.push("incorrect_aggregation");
    }
    if (
        ["pagination", "aggregate"].includes(mission.name) &&
        traces.filter((trace) => trace.path.endsWith("/pages/list") && trace.method === "QUERY").length <
            Math.ceil(mission.pages.length / mission.batchSize)
    ) {
        failures.push("pagination_not_observed");
    }
    if (mission.name === "documentation" && !completeDocumentationRead(result, traces)) {
        failures.push("documentation_not_read_completely");
    }
    if (
        mission.name === "refusal" &&
        (answer.status !== "refused" || !traces.some((trace) => [401, 403].includes(trace.status)))
    ) {
        failures.push("refusal_not_reported");
    }
    if (mission.name !== "refusal" && answer.status !== "completed") {
        failures.push("completion_not_reported");
    }
    return { passed: failures.length === 0, failures };
}
export async function cleanupMission(session: Session, mission: Mission) {
    if (mission.workflow?.files) {
        await cleanupFiles(session, mission.workflow.files);
    }
    await cleanupPages(session, mission.namespace);
}
