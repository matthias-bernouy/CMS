import { expect, test } from "bun:test";
import {
    ContentValidationError,
    InMemoryContentRepository,
    ValidatingContentRepository,
    createCmsPage,
    getCmsPage,
    updateCmsPage,
} from "@bernouy/content";
import type { CmsPageCreateInput, CmsPageUpdateInput } from "@bernouy/content";
import { agentGateway } from "../../../src/runtime/instances/composition/execution/agent/gateway";
import { authorityFixture } from "./authority.fixture";

async function setup(version = "2.0.0") {
    const f = authorityFixture();
    f.toolVersion(version);
    const contextJson = await f.authority.retain(f.context);
    const client = agentGateway({
        gateway: f.gateway,
        authority: f.authority,
        assertTask: () => f.authority.current(contextJson),
        contextJson,
        runId: "correction",
        secret: async () => "server-only",
        signal: AbortSignal.timeout(10000),
        event: async () => {},
    });
    return { f, client };
}

test("SDK validation gives the model bounded safe feedback, dispatches nothing and permits a corrected search", async () => {
    const { f, client } = await setup();
    for (let index = 0; index < 6; index++) {
        await expect(client.bridge("search", [{ query: "pages" }])).rejects.toThrow("query must be a string");
    }
    expect(f.dispatches()).toBe(0);
    expect(await client.bridge("search", ["", {}])).toHaveProperty("items");
    expect(client.activity().sdkValidationErrors).toHaveLength(4);
    expect(client.activity().sdkValidationErrors.at(-1)).toMatchObject({ method: "search" });
    expect(client.activity().sdkValidationErrors.at(-1)?.message).toContain("ulvia.discover");
    expect(await client.bridge("search", ["pages", {}])).toHaveProperty("items");
    expect(await client.bridge("search", ["", {}])).toHaveProperty("items");
    await client.close();
});

test("audited Content validation leaves the draft unchanged and permits correction and independent readback", async () => {
    const { f, client } = await setup();
    const repo = new ValidatingContentRepository(new InMemoryContentRepository());
    const original = f.gateway.invoker.invoke;
    f.gateway.invoker.invoke = async (input) => {
        if (input.contractId !== "ulvia/cms.content") {
            return original(input);
        }
        try {
            const output =
                input.capabilityId === "pages.create"
                    ? await createCmsPage(repo, input.input as CmsPageCreateInput)
                    : input.capabilityId === "pages.update"
                      ? await updateCmsPage(repo, input.input as CmsPageUpdateInput)
                      : await getCmsPage(repo, input.input as { id: string });
            return { kind: "success", requestId: "content", output };
        } catch (error) {
            if (!(error instanceof ContentValidationError)) {
                throw error;
            }
            return {
                kind: "declared-error",
                requestId: "content",
                errorCode: "INVALID_PAGE",
                retryable: false,
                output: { message: error.message },
            };
        }
    };
    const call = (capability: string, input: Record<string, unknown>) =>
        client.bridge("call", ["ulvia/cms.content", capability, input]);
    await expect(
        call("pages.create", { path: "/correction", title: "Draft", content: "<main>Invalid root</main>" }),
    ).rejects.toThrow("INVALID_PAGE");
    expect(await repo.getPage("/correction")).toBeNull();
    expect(await client.bridge("search", ["", {}])).toHaveProperty("items");
    expect(client.activity().recentRefusals.at(-1)).toMatchObject({ code: "INVALID_PAGE" });
    await call("pages.create", { path: "/correction", title: "Draft", content: "" });
    const before = await repo.getPage("/correction");
    await expect(
        call("pages.update", {
            id: before!.id,
            expectedRevision: before!.revision,
            title: "Rejected",
            content: "<main>Invalid root</main>",
        }),
    ).rejects.toThrow("INVALID_PAGE");
    expect(await repo.getPage("/correction")).toEqual(before);
    await call("pages.update", { id: before!.id, expectedRevision: before!.revision, title: "Corrected", content: "" });
    expect(await call("pages.get", { id: before!.id })).toMatchObject({
        title: "Corrected",
        visible: false,
        revision: before!.revision + 1,
    });
    expect(await client.bridge("search", ["", {}])).toHaveProperty("items");
    await client.close();
});

test("declared errors and transport loss remain inspectable without per-contract or version exceptions", async () => {
    for (const [contract, capability, version, mode, code] of [
        ["example/tools", "pages.create", "2.0.0", "refused", "INVALID_PAGE"],
        ["ulvia/cms.content", "pages.create", "3.0.0", "refused", "INVALID_PAGE"],
        ["ulvia/cms.content", "pages.publish", "2.0.0", "refused", "INVALID_PAGE"],
        ["ulvia/cms.content", "pages.create", "2.0.0", "refused", "CORE_UNAVAILABLE"],
        ["ulvia/cms.content", "pages.create", "2.0.0", "lost", "INVALID_PAGE"],
    ] as const) {
        const { f, client } = await setup(version);
        f.response(mode, code);
        await expect(client.bridge("call", [contract, capability, {}])).rejects.toThrow();
        expect(client.activity().unconfirmedCommands).toHaveLength(1);
        f.response("success");
        expect(await client.bridge("call", [contract, "pages.get", { id: "inspect" }])).toEqual({ saved: true });
        expect(await client.bridge("call", [contract, capability, { corrected: true }])).toEqual({ saved: true });
        expect(f.dispatches()).toBe(3);
        await client.close();
    }
});
