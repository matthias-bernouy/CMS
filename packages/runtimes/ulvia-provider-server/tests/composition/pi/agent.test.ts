import { expect, test } from "bun:test";
import { runTask, newTaskCheckpoint } from "@bernouy/agent-runtime";
import type { TaskCheckpoint } from "@bernouy/agent-runtime";
import { piAgentPorts } from "../../../src/runtime/instances/composition/execution/agent/engines/pi/ports";
import { harness } from "./harness";
const limits = {
    maxSteps: null,
    maxTokens: null,
    maxContextChars: 96000,
    maxCodeChars: 16384,
    maxOutputChars: 60000,
    maxResponseChars: 12000,
};
const completed = {
    name: "finish_task",
    text: "Draft saved and independently read back. Browser capture was unavailable; visual fidelity is unverified.",
};
test("real Pi SDK continues after optional capture refusal, with one host execution per tool and reviewed completion", async () => {
    const h = harness([
        { name: "javascript", code: "capture()" },
        { name: "javascript", code: "saveAndReadDraft()" },
        completed,
    ]);
    const ports = await piAgentPorts(h.options);
    try {
        const result = await runTask(
            newTaskCheckpoint(true),
            limits,
            { ...ports, authorize: async () => {}, save: async () => {}, progress: async () => {} },
            h.options.signal,
        );
        expect(result.status).toBe("completed");
        expect(h.executions).toEqual(["execution:1:capture()", "execution:2:saveAndReadDraft()"]);
        expect(h.requests).toHaveLength(3);
        expect(h.requests[1]!.prompt).toContain("Browser BUSY");
        expect(h.requests[2]!.prompt).toContain("page-1");
        expect(result.usage).toEqual({ input: 303, output: 62 });
        expect(h.requests[0]!.prompt).not.toContain('"name":"bash"');
        expect(h.requests[0]!.prompt).not.toContain('"name":"read"');
    } finally {
        await ports.close();
    }
});
test("host handoff retains the exact proposal, starts no speculative inference, and executes the mutation once", async () => {
    const h = harness([{ name: "javascript", code: "saveAndReadDraft()" }, completed]);
    let checkpoint: TaskCheckpoint = newTaskCheckpoint(true);
    const first = await piAgentPorts(h.options);
    try {
        checkpoint = await runTask(
            checkpoint,
            limits,
            {
                ...first,
                shouldYield: () => h.state.action !== null,
                authorize: async () => {},
                save: async () => {},
                progress: async () => {},
            },
            h.options.signal,
        );
        expect(checkpoint.status).toBe("paused");
        expect(h.executions).toHaveLength(0);
        expect(h.requests).toHaveLength(1);
    } finally {
        await first.close();
    }
    const second = await piAgentPorts(h.options);
    try {
        const result = await runTask(
            checkpoint,
            limits,
            { ...second, authorize: async () => {}, save: async () => {}, progress: async () => {} },
            h.options.signal,
        );
        expect(result.status).toBe("completed");
        expect(h.executions).toEqual(["execution:1:saveAndReadDraft()"]);
        expect(h.requests).toHaveLength(2);
        expect(h.requests[1]!.prompt).toContain("page-1");
    } finally {
        await second.close();
    }
});
test("an unconfirmed CMS effect reaches Pi for inspection and continuation without replaying the old mutation", async () => {
    const h = harness([
        { name: "javascript", code: "unknownWrite()" },
        { name: "javascript", code: "inspectCurrentState()" },
        completed,
    ]);
    h.uncertain();
    const ports = await piAgentPorts(h.options);
    try {
        const result = await runTask(
            newTaskCheckpoint(true),
            limits,
            { ...ports, authorize: async () => {}, save: async () => {}, progress: async () => {} },
            h.options.signal,
        );
        expect(result.status).toBe("completed");
        expect(h.requests).toHaveLength(3);
        expect(h.requests[1]!.prompt).toContain("unconfirmed");
        expect(h.requests[1]!.prompt).toContain("read current resource state");
        expect(h.executions).toEqual(["execution:1:unknownWrite()", "execution:2:inspectCurrentState()"]);
    } finally {
        await ports.close();
    }
});
test("Pi automatic compaction persists its summary and continues without replaying a model response", async () => {
    const h = harness([{ name: "javascript", code: "saveAndReadDraft()" }, completed]);
    h.tokens(60000);
    h.options.base.execute = async () => ({ output: "Verified draft receipt ".repeat(2200), uncertain: false });
    const ports = await piAgentPorts(h.options);
    try {
        const result = await runTask(
            newTaskCheckpoint(true),
            limits,
            { ...ports, authorize: async () => {}, save: async () => {}, progress: async () => {} },
            h.options.signal,
        );
        expect(result.status).toBe("completed");
        expect(h.requests.some((request) => request.prompt.includes("This is a context summarization request."))).toBe(
            true,
        );
        expect(h.state.entries.some((entry) => (entry as { type: string }).type === "compaction")).toBe(true);
        expect(
            h.requests.filter((request) => !request.prompt.includes("This is a context summarization request.")),
        ).toHaveLength(2);
        expect(result.usage.input).toBe(120103);
    } finally {
        await ports.close();
    }
});
test("a second user turn retains the Pi conversation and exact confirmed resource IDs", async () => {
    const h = harness([
        { name: "javascript", code: "saveAndReadDraft()" },
        completed,
        { name: "javascript", code: "readExistingDraft()" },
        completed,
    ]);
    const first = await piAgentPorts(h.options);
    try {
        await runTask(
            newTaskCheckpoint(true),
            limits,
            { ...first, authorize: async () => {}, save: async () => {}, progress: async () => {} },
            h.options.signal,
        );
    } finally {
        await first.close();
    }
    h.state.runId = crypto.randomUUID();
    h.state.usage = { input: 0, output: 0 };
    h.state.finished = false;
    h.record.conversation.messages.push({ role: "user", text: "Read the same draft again; do not create another." });
    const second = await piAgentPorts(h.options);
    try {
        const result = await runTask(
            newTaskCheckpoint(true),
            limits,
            { ...second, authorize: async () => {}, save: async () => {}, progress: async () => {} },
            h.options.signal,
        );
        expect(result.status).toBe("completed");
        expect(h.requests[2]!.prompt).toContain("page-1");
        expect(h.requests[2]!.prompt).toContain("Read the same draft again");
        expect(h.executions.filter((item) => item.includes("saveAndReadDraft"))).toHaveLength(1);
        expect(result.usage).toEqual({ input: 203, output: 42 });
    } finally {
        await second.close();
    }
});
test("a refused completion review reaches Pi as feedback before it proposes a corrected result", async () => {
    const h = harness([completed, { name: "javascript", code: "readExistingDraft()" }, completed]);
    let reviews = 0;
    h.options.base.review = async () => ({
        accepted: ++reviews > 1,
        reason: "Need an independent current readback",
        usage: { input: 3, output: 2 },
    });
    const ports = await piAgentPorts(h.options);
    try {
        const result = await runTask(
            newTaskCheckpoint(true),
            limits,
            { ...ports, authorize: async () => {}, save: async () => {}, progress: async () => {} },
            h.options.signal,
        );
        expect(result.status).toBe("completed");
        expect(h.requests[1]!.prompt).toContain("Need an independent current readback");
        expect(reviews).toBe(2);
    } finally {
        await ports.close();
    }
});
test("an ambiguous submitted inference is never resubmitted by a restored Pi coordinator", async () => {
    const h = harness([completed]);
    h.options.calls.poll = async () => {
        throw new Error("Transport outcome unknown");
    };
    const first = await piAgentPorts(h.options);
    try {
        await expect(
            runTask(
                newTaskCheckpoint(true),
                limits,
                { ...first, authorize: async () => {}, save: async () => {}, progress: async () => {} },
                h.options.signal,
            ),
        ).rejects.toThrow("Transport outcome unknown");
    } finally {
        await first.close();
    }
    expect(h.state.pendingModel).not.toBeNull();
    const second = await piAgentPorts(h.options);
    try {
        await expect(
            runTask(
                newTaskCheckpoint(true),
                limits,
                { ...second, authorize: async () => {}, save: async () => {}, progress: async () => {} },
                h.options.signal,
            ),
        ).rejects.toThrow();
    } finally {
        await second.close();
    }
    expect(h.requests).toHaveLength(1);
    expect(h.executions).toHaveLength(0);
});
