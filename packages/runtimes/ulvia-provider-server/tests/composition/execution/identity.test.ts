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
import type { ExecutionGateway } from "../../../src/runtime/instances/composition/execution/access/sources";
test("Agent route resolution refuses a foreign Provider without falling back to another identity", async () => {
    const calls: string[] = [];
    const route = (contractId: string, providerId: string, accountId: string) => ({
        source: { release: { sourceId: contractId } },
        selection: { sourceId: contractId, installationId: providerId },
        installation: { installation: { authorityId: providerId, accountId } },
    });
    const gateway = {
        siteId: "site",
        routes: {
            resolve: async (_site: string, id: string) => {
                calls.push(id);
                return route(id, "foreign", "instance");
            },
        },
    } as unknown as ExecutionGateway;
    expect(await selectedAgentRoute(gateway, "instance", "local")).toBeNull();
    expect(calls).toEqual(["ulvia/agents"]);
    expect(await selectedAgentRoute(gateway, "other-instance", "foreign")).toBeNull();
    expect((await selectedAgentRoute(gateway, "instance", "foreign"))?.selection.sourceId).toBe("ulvia/agents");
});
