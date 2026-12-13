import { expect, test } from "bun:test";
import { taskIdempotencyKey } from "../../../src/runtime/instances/composition/execution/agent/state/identity";
test("model-chosen idempotency keys cannot borrow another conversation's Browser session or business result", () => {
    const key = "court-side-browser-create-20261209";
    const first = taskIdempotencyKey("run-a", "ulvia/browser", "sessions.create", key);
    expect(first).toBe(taskIdempotencyKey("run-a", "ulvia/browser", "sessions.create", key));
    expect(first).not.toBe(taskIdempotencyKey("run-b", "ulvia/browser", "sessions.create", key));
    expect(first).not.toBe(taskIdempotencyKey("run-a", "ulvia/cms.content", "pages.create", key));
    expect(first).toMatch(/^[a-z0-9-]{1,128}$/u);
    expect(() => taskIdempotencyKey("run-a", "ulvia/browser", "sessions.create", "invalid key")).toThrow("Invalid SDK");
});

import { selectedAgentRoute } from "../../../src/runtime/instances/composition/execution/agent/state/contracts";
import type { createProviderGateway } from "../../../src/runtime/gateway/createProviderGateway";
test("Agent route resolution keeps a foreign generic Provider out of the retained local executor and budget", async () => {
    const calls: string[] = [];
    const route = (contractId: string, providerId: string, accountId: string) => ({
        selection: { contractId, installationId: providerId },
        installation: { installation: { providerId, accountId } },
    });
    const gateway = {
        siteId: "site",
        routes: {
            resolve: async (_site: string, id: string) => {
                calls.push(id);
                return id === "ulvia/agents" ? route(id, "foreign", "instance") : route(id, "local", "instance");
            },
        },
    } as unknown as Awaited<ReturnType<typeof createProviderGateway>>;
    expect((await selectedAgentRoute(gateway, "instance", "local"))?.selection.contractId).toBe("ulvia/cms.agents");
    expect(calls).toEqual(["ulvia/agents", "ulvia/cms.agents"]);
    expect(await selectedAgentRoute(gateway, "other-instance", "local")).toBeNull();
});
