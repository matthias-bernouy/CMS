import { administrator, mintToken, revokeToken, sdk } from "../backend/gateway";
import { checkScope, contentContract, isDraftScope } from "../backend/policy";
import type { LabConfig, Scope, Run } from "../backend/types";
import type { Store } from "../backend/store";
import type { Agent } from "../backend/agent";
export async function handleApi(
    config: LabConfig,
    configPath: string,
    store: Store,
    agent: Agent,
    request: Request,
    suffix: string,
    json: (value: unknown, status?: number) => Response,
) {
    const url = new URL(request.url);
    try {
        if (url.origin !== config.origin) {
            return json({ error: "Wrong instance" }, 403);
        }
        if (request.method !== "GET" && request.headers.get("origin") !== config.origin) {
            return json({ error: "Same-origin request required" }, 403);
        }
        const cookie = request.headers.get("cookie") ?? "";
        const owner = await administrator(config, cookie);
        if (suffix === "/api/state" && request.method === "GET") {
            const current = (await Bun.file(configPath).json()) as LabConfig;
            return json({
                model: config.model,
                pages: current.pages ?? [],
                limits: { steps: 8, bridgeCalls: 40, runSeconds: 300 },
                conversations: store.state.conversations.filter((value) => value.owner === owner),
                isolation: "Local prototype: networkless container; persistent files, no memory hibernation yet.",
            });
        }
        if (request.method !== "POST" || !(request.headers.get("content-type") ?? "").startsWith("application/json")) {
            return json({ error: "JSON POST required" }, 415);
        }
        const input = (await request.json()) as Record<string, unknown>;
        if (suffix === "/api/conversations") {
            const scope = input.scope as Scope;
            checkScope(scope);
            const current = (await Bun.file(configPath).json()) as LabConfig;
            if (
                (isDraftScope(scope) && !current.pages?.some((page) => page.id === scope.pageId)) ||
                Object.keys(input).some((key) => key !== "scope")
            ) {
                throw new Error("Choose a lab draft");
            }
            const conversation = {
                id: crypto.randomUUID(),
                owner,
                title: "New conversation",
                scope,
                messages: [],
                runs: [],
                createdAt: new Date().toISOString(),
            };
            await store.update(() => {
                if (store.state.conversations.length >= 20) {
                    throw new Error("Conversation quota reached");
                }
                store.state.conversations.push(conversation);
            });
            return json(conversation);
        }
        const conversation = store.owned(String(input.conversationId), owner);
        if (suffix === "/api/send") {
            if (
                typeof input.message !== "string" ||
                !input.message.trim() ||
                input.message.length > 8000 ||
                Object.keys(input).some((key) => !["conversationId", "message"].includes(key))
            ) {
                throw new Error("Message must contain 1..8000 characters");
            }
            const run: Run = {
                id: crypto.randomUUID(),
                state: "running",
                steps: 0,
                events: [],
                usage: { input: 0, output: 0 },
                pendingMutation: false,
            };
            await store.update(() => {
                if (
                    conversation.runs.some((value) => value.state === "running") ||
                    new Set([
                        ...agent.active.keys(),
                        ...store.state.conversations
                            .flatMap((value) => value.runs)
                            .filter((value) => value.state === "running")
                            .map((value) => value.id),
                    ]).size >= 2 ||
                    conversation.messages.length >= 60 ||
                    conversation.runs.length >= 30
                ) {
                    throw new Error("Conversation is busy or its quota was reached");
                }
                conversation.messages.push({ role: "user", text: String(input.message) });
                conversation.title = String(input.message).slice(0, 70);
                conversation.runs.push(run);
            });
            void agent.run(conversation, run, cookie).catch(() => {
                for (const controller of agent.active.values()) {
                    controller.abort();
                }
                console.error("Agent stopped after a persistence or cleanup failure; recovery is required.");
            });
            return json({ runId: run.id }, 202);
        }
        if (suffix === "/api/cancel") {
            const run = conversation.runs.find((value) => value.id === input.runId);
            if (!run) {
                throw new Error("Run not found");
            }
            agent.active.get(run.id)?.abort();
            return json({ requested: true });
        }
        if (suffix === "/api/inspect") {
            if (!isDraftScope(conversation.scope)) {
                return json({
                    scope: conversation.scope,
                    instanceId: config.instanceId,
                    origin: config.origin,
                    discovery: "Use the SDK to inspect the resources relevant to this task.",
                });
            }
            const token = await mintToken(config, cookie);
            try {
                return json(
                    await sdk(config, token.token).call(contentContract, "pages.get", {
                        id: conversation.scope.pageId,
                    }),
                );
            } finally {
                await revokeToken(config, cookie, token.metadata.id).catch(() => {});
            }
        }
        return json({ error: "Not found" }, 404);
    } catch (error) {
        const message = String(error instanceof Error ? error.message : error);
        return json({ error: message }, message.includes("sign-in") ? 401 : message.includes("not found") ? 404 : 422);
    }
}
