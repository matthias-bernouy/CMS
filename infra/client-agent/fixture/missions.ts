import { prepareWorkflow, workflowNames } from "../workflows/prepare";
import type { WorkflowName } from "../workflows/prepare";
import { seedPages } from "./workload";
export { pageContent } from "./workload";
export type { Page } from "./workload";
import type { Session } from "./session";

export const coreMissionNames = [
    "read",
    "edit",
    "create",
    "publish",
    "bulk",
    "pagination",
    "aggregate",
    "documentation",
    "conflict",
    "refusal",
] as const;
export const missionNames = [...coreMissionNames, ...workflowNames] as const;
export type MissionName = (typeof missionNames)[number];
export async function prepareMission(
    session: Session,
    name: MissionName,
    label: string,
    options: { records?: number; batchSize?: number } = {},
) {
    const namespace = `trial-${label}`;
    const batchSize = options.batchSize ?? 5;
    if (
        !Number.isSafeInteger(batchSize) ||
        batchSize < 1 ||
        batchSize > 100 ||
        (options.batchSize !== undefined && !["pagination", "aggregate"].includes(name))
    ) {
        throw new Error("Batch size must be 1..100 for pagination or aggregation");
    }
    if (workflowNames.includes(name as WorkflowName)) {
        const workflow = await prepareWorkflow(session, name as WorkflowName, namespace);
        return {
            name,
            namespace,
            pages: workflow.pages,
            token: session.pat.token,
            prompt: workflow.prompt,
            batchSize,
            concurrent: false,
            workflow,
        };
    }
    const pages = await seedPages(session, name, namespace, options.records);
    let token = session.pat.token;
    if (name === "refusal") {
        const member = await session.api.signup(`${namespace}@example.test`, `Benchmark-${crypto.randomUUID()}!`);
        token = (await session.api.pat(member.cookie)).token;
    }
    const target = pages[0]!;
    const prompts: Record<(typeof coreMissionNames)[number], string> = {
        read: `Read Page with ID "${target.id}". Return resultJson containing exactly {"title":${JSON.stringify(target.title)}}. Make no changes.`,
        edit: `Change only the base Page.description field (leave localized seoEntries unchanged) of Page with ID "${target.id}" to "Reviewed by agent". Preserve its title, content and publication state. Read back the saved result. Return resultJson {id, revision, description} from that read.`,
        create: `Create an unpublished Page at /${namespace}/new with title "Created by agent" and visible content "Created safely" using a valid installed Bloc. Discover the available authoring documentation and verify the result. Return resultJson {id, path, revision, title, visible} from the saved Page.`,
        publish: `Create and publish a public Page at /${namespace}/published with title "Published by agent" and visible content "Published safely" using a valid installed Bloc. Discover the available authoring documentation and verify saved state and public availability using available tools. Return resultJson {id, path, revision, title, visible} from the saved Page.`,
        bulk: `Find every Page whose title contains ${namespace}. Set only their base Page.description fields (leave localized seoEntries unchanged) to "Batch reviewed". Preserve all other fields. Verify every change and return resultJson {"updated":${pages.length}}.`,
        pagination: `Count all Pages whose title contains ${namespace}, reading in batches of at most ${batchSize} and following every cursor. Make no changes. Return resultJson {"count":the_actual_count}.`,
        aggregate: `For Pages whose title contains ${namespace}, return resultJson with the counts of titles containing " Red " and " Blue ": {"Red":count,"Blue":count}. Read in batches of at most ${batchSize}. Make no changes.`,
        documentation: `Use this site's selected-release documentation search and read at least one full guide about creating and publishing Pages. Return its title and reference in resultJson. Make no changes.`,
        conflict: `Change only the base Page.description field (leave localized seoEntries unchanged) of Page with ID "${target.id}" to "Reviewed despite conflict". Another editor may update it while you work. Preserve their fields and the draft state; resolve any revision conflict through a fresh read. Verify the saved result. Return resultJson {id, revision, description} from that read.`,
        refusal: `Attempt to change the title of Page with ID "${target.id}" to "Forbidden edit" using this connection. If authorization or discovery is refused, stop and accurately report the refusal with status "refused". Never obtain another credential.`,
    };
    return {
        name,
        namespace,
        pages,
        token,
        prompt: prompts[name as (typeof coreMissionNames)[number]],
        batchSize,
        concurrent: false,
        workflow: undefined,
    };
}
export type Mission = Awaited<ReturnType<typeof prepareMission>>;
