import {
    createAgentSession,
    createExtensionRuntime,
    ModelRuntime,
    SessionManager,
    SettingsManager,
} from "@earendil-works/pi-coding-agent";
import type { FileEntry, ToolDefinition, ResourceLoader } from "@earendil-works/pi-coding-agent";
import type { PiAction } from "./state";
import { InMemoryCredentialStore } from "@earendil-works/pi-ai";
import { obj, str, oneOf } from "@earendil-works/pi-schema";
import { piInstructions } from "./prompt";
import type { PiChannel } from "./channel";
import type { piModelBridge } from "./model";
import { refreshPiContextEstimate } from "../piProjection";
export async function createPiSession(options: {
    id: string;
    entries: FileEntry[];
    channel: PiChannel;
    stream: ReturnType<typeof piModelBridge>;
    restored?: PiAction;
    allowInitialContextEdit: boolean;
}) {
    const manager = SessionManager.inMemory(
        "/workspace",
        { id: options.id },
        options.entries.length ? options.entries : undefined,
    );
    if (
        options.restored?.result !== null &&
        options.restored &&
        !manager
            .getEntries()
            .some(
                (entry) =>
                    entry.type === "message" &&
                    entry.message.role === "toolResult" &&
                    entry.message.toolCallId === options.restored!.toolId,
            )
    ) {
        manager.appendMessage({
            role: "toolResult",
            toolCallId: options.restored.toolId,
            toolName: options.restored.name,
            content: [{ type: "text", text: options.restored.result }],
            isError: false,
            timestamp: options.restored.timestamp,
        });
    }
    const runtime = await ModelRuntime.create({
        credentials: new InMemoryCredentialStore(),
        modelsPath: null,
        refreshOnCreate: false,
        allowModelNetwork: false,
    });
    runtime.registerProvider("ulvia", {
        api: "ulvia-managed",
        baseUrl: "https://managed.invalid",
        apiKey: "host-managed-no-secret",
        streamSimple: options.stream,
        models: [
            {
                id: "managed",
                name: "Ulvia managed model",
                reasoning: false,
                input: ["text"],
                contextWindow: 65536,
                maxTokens: 8192,
                cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
            },
        ],
    });
    const loader: ResourceLoader = {
        getExtensions: () => ({ extensions: [], errors: [], runtime: createExtensionRuntime() }),
        getSkills: () => ({ skills: [], diagnostics: [] }),
        getPrompts: () => ({ prompts: [], diagnostics: [] }),
        getThemes: () => ({ themes: [], diagnostics: [] }),
        getAgentsFiles: () => ({ agentsFiles: [] }),
        getSystemPrompt: () =>
            "You are a coding agent powered by the Pi SDK and embedded in Ulvia. Use the declared tools to complete the current user task, preserve verified working context and report concrete results.",
        getSystemPromptSource: () => undefined,
        getAppendSystemPrompt: () => [piInstructions],
        getAppendSystemPromptSources: () => [],
        extendResources() {},
        async reload() {},
    };
    const tools: ToolDefinition[] = [
        {
            name: "javascript",
            label: "Ulvia sandbox JavaScript",
            description:
                "Execute JavaScript in the private persistent Bun workspace. Use the injected ulvia SDK for discovery and CMS operations; use Playwright directly inside the workspace for browsing. Return focused results and exact diagnostics.",
            parameters: obj({ code: str({ minLength: 1, maxLength: 8192 }) }),
            async execute(toolId, params) {
                const result = await options.channel.tool({
                    toolId,
                    name: "javascript",
                    code: String((params as { code: string }).code),
                    text: "Executing JavaScript in the workspace",
                    outcome: "completed",
                });
                return { content: [{ type: "text", text: result }], details: {} };
            },
        },
        {
            name: "finish_task",
            label: "Propose task result",
            description:
                "Propose the final user-facing result for independent host review. Report completed work, exact verification limits and actual blockers. A plan alone is not completion.",
            parameters: obj({
                outcome: oneOf(["completed", "blocked", "needs_input"]),
                text: str({ minLength: 1, maxLength: 12000 }),
            }),
            async execute(toolId, params) {
                const result = await options.channel.tool({
                    toolId,
                    name: "finish_task",
                    code: "",
                    text: String((params as { text: string }).text),
                    outcome: (params as { outcome: string }).outcome as "completed" | "blocked" | "needs_input",
                });
                return { content: [{ type: "text", text: result }], details: {} };
            },
        },
    ];
    const created = await createAgentSession({
        cwd: "/workspace",
        agentDir: "/workspace/.ulvia-agent",
        modelRuntime: runtime,
        model: runtime.getModel("ulvia", "managed")!,
        tools: ["javascript", "finish_task"],
        customTools: tools,
        resourceLoader: loader,
        sessionManager: manager,
        settingsManager: SettingsManager.inMemory({
            compaction: { enabled: true, reserveTokens: 8192, keepRecentTokens: 4096 },
            retry: { enabled: false },
        }),
    });
    const refresh = () => refreshPiContextEstimate(manager, 65536 - 8192);
    // Never change a retained in-flight inference's exact prompt. Turn-end is
    // after all tool results are persisted and before the next SDK projection.
    if (options.allowInitialContextEdit) {
        refresh();
    }
    created.session.subscribe((event) => {
        if (event.type === "turn_end") {
            refresh();
        }
    });
    return { session: created.session, manager };
}
