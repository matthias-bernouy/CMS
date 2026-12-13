import { expect, test } from "bun:test";
import { taskPrompt, executionEvidence, hostEnvironment } from "../backend/context";
import type { LabConfig, Conversation } from "../backend/types";

const config: LabConfig = {
    root: "/private/host/path",
    origin: "http://agent.localhost:18500",
    edgeUrl: "http://127.0.0.1:18501",
    providerUrl: "http://127.0.0.1:18503",
    network: "private-network",
    image: "private-provider-image",
    sandboxImage: "sandbox-image",
    operatorToken: "SECRET_OPERATOR",
    edgeSecret: "SECRET_EDGE",
    sessionSecret: "SECRET_SESSION",
    kek: "SECRET_KEK",
    model: "model",
    instanceId: "instance:current",
};
const conversation: Conversation = {
    id: "conversation",
    owner: "private-owner",
    title: "Task",
    scope: { pageId: "draft", fields: ["description"] },
    messages: [{ role: "user", text: "Can you reproduce an external website?" }],
    runs: [],
    createdAt: new Date().toISOString(),
};
test("model context identifies the already selected CMS without leaking host credentials", () => {
    const prompt = taskPrompt(config, conversation, []);
    expect(prompt).toContain(config.origin);
    expect(prompt).toContain(config.instanceId!);
    expect(prompt).toContain('"availableCapabilities":["pages.get","pages.update"]');
    for (const secret of [
        config.root,
        config.operatorToken,
        config.edgeSecret,
        config.sessionSecret,
        config.kek,
        conversation.owner,
    ]) {
        expect(prompt).not.toContain(secret);
    }
});
test("read-only context does not advertise an executable write capability", () => {
    const prompt = taskPrompt(config, { ...conversation, scope: { pageId: "draft", fields: [] } }, []);
    expect(prompt).toContain('"availableCapabilities":["pages.get"]');
    expect(prompt).not.toContain('"availableCapabilities":["pages.get","pages.update"]');
});
test("missing instance identity refuses model invocation instead of guessing a project", () => {
    expect(() => taskPrompt({ ...config, instanceId: undefined }, conversation, [])).toThrow("verified CMS instance");
});

test("instance context bootstraps the SDK and discovers live capabilities instead of a fixed list", () => {
    const prompt = taskPrompt(config, { ...conversation, scope: { mode: "instance" } }, []);
    expect(prompt).toContain("ulvia.search('task keywords', {includeInput:true})");
    expect(prompt).toContain("ulvia.searchDocumentation");
    expect(prompt).toContain("ulvia.readDocumentation");
    expect(prompt).toContain("ulvia.describe");
    expect(prompt).not.toContain('"availableCapabilities"');
    expect(prompt).not.toContain('"unavailableTools"');
    expect(prompt).toContain("Search the live catalogue");
});

test("host discovery example is valid protocol JSON and observations preserve returned JSON", () => {
    const prompt = taskPrompt(config, { ...conversation, scope: { mode: "instance" } }, [
        {
            executionId: "proof",
            code: "read()",
            output: JSON.stringify({ logs: [JSON.stringify({ items: [{ id: "capability" }] })] }),
        },
    ]);
    const line = prompt.split("\n").find((value) => value.startsWith("A valid discovery decision is "))!;
    const example = JSON.parse(line.slice("A valid discovery decision is ".length, -1));
    expect(example.kind).toBe("execute");
    expect(example.outcome).toBe("none");
    expect(prompt).toContain('"output":{"logs":[{"items":[{"id":"capability"}]}]}');
});

test("review and decision share actual host limits without exposing operator configuration", () => {
    const environment = hostEnvironment(config, { ...conversation, scope: { mode: "instance" } });
    expect(environment.directNetwork).toBe(false);
    expect(environment.nativeInferenceTools).toBe(false);
    const serialized = JSON.stringify(environment);
    expect(serialized).not.toContain(config.root);
    expect(serialized).not.toContain(config.operatorToken);
    expect(serialized).not.toContain("unavailableTools");
});
test("evidence preserves complete first and last observations past the former truncation limit", () => {
    const observations = [
        {
            executionId: "bootstrap:catalogue",
            code: "catalogue()",
            output: JSON.stringify({ logs: [JSON.stringify({ items: ["first-live-contract"], nextCursor: null })] }),
        },
        { executionId: "large", code: "read()", output: JSON.stringify({ logs: ["x".repeat(62000)] }) },
        {
            executionId: "last",
            code: "inspect()",
            output: JSON.stringify({ logs: [JSON.stringify({ verified: true })] }),
        },
    ];
    const evidence = JSON.parse(executionEvidence(observations));
    expect(evidence).toHaveLength(3);
    expect(evidence[0].output.logs[0].items).toEqual(["first-live-contract"]);
    expect(evidence[2].output.logs[0]).toEqual({ verified: true });
    expect(() => executionEvidence([{ output: "x".repeat(128001) }])).toThrow("compaction");
});
