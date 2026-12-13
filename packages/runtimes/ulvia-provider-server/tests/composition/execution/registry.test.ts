import { expect, test } from "bun:test";
import { ExecutionMachines } from "../../../src/runtime/instances/composition/execution/microvm/registry";
import type { SandboxExecutionBackend, Environment } from "@bernouy/sandbox-service";
const env: Environment = {
    id: crypto.randomUUID(),
    epoch: 1,
    profileRef: "javascript",
    state: "active",
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
};
function fixture(machines: ExecutionMachines, instance = "instance") {
    let references = 0,
        executions = 0,
        closes = 0,
        deny = false,
        failClose = false;
    const sandbox: SandboxExecutionBackend = {
        async create(owner, environment) {
            if (deny) {
                throw new Error("Quota refused before boot");
            }
            routes.sandboxStarted(owner, environment);
        },
        async execute() {
            executions++;
            return { logs: ["owned variable and file"] };
        },
        async close() {
            if (failClose) {
                throw new Error("Physical stop unknown");
            }
            closes++;
        },
    };
    const routes = machines.attach(
        instance,
        {
            retain() {
                references++;
                let released = false;
                return () => {
                    if (!released) {
                        released = true;
                        references--;
                    }
                };
            },
        },
        { sandbox: () => sandbox },
    );
    return {
        routes,
        references: () => references,
        executions: () => executions,
        closes: () => closes,
        deny: () => {
            deny = true;
        },
        fail: (value: boolean) => {
            failClose = value;
        },
    };
}
test("a queued worker or request from another composition revision reaches the creating compute and its settlement", async () => {
    const machines = new ExecutionMachines(),
        first = fixture(machines),
        second = fixture(machines),
        foreign = fixture(machines, "other-instance");
    const signal = AbortSignal.timeout(1000);
    await first.routes.sandbox.create("provider-a", env, signal);
    expect(first.references()).toBe(1);
    const bridge = async () => 42;
    first.routes.bridges.set(env.id, bridge);
    expect(second.routes.bridges.get(env.id)).toBe(bridge);
    expect(foreign.routes.bridges.has(env.id)).toBe(false);
    const executionId = crypto.randomUUID();
    const execution = { workspaceId: env.id, call: bridge, signal, uncertain: () => false, authorize: async () => {} };
    first.routes.workspaceExecutions.set(executionId, execution);
    expect(second.routes.workspaceExecutions.get(executionId)).toBe(execution);
    expect(second.routes.workspaceExecutions.has(crypto.randomUUID())).toBe(false);
    expect(foreign.routes.workspaceExecutions.has(executionId)).toBe(false);
    first.routes.workspaceExecutions.delete(executionId);
    expect(second.routes.workspaceExecutions.has(executionId)).toBe(false);
    await second.routes.sandbox.execute("provider-a", env, "execution", "code", signal, async () => {});
    expect(first.executions()).toBe(1);
    expect(second.executions()).toBe(0);
    await expect(
        second.routes.sandbox.execute("provider-b", env, "execution", "code", signal, async () => {}),
    ).rejects.toThrow("unavailable");
    await expect(foreign.routes.sandbox.close("provider-a", env, signal)).rejects.toThrow("unconfirmed");
    await second.routes.sandbox.close("provider-a", env, signal);
    expect(first.closes()).toBe(1);
    expect(first.references()).toBe(0);
    first.routes.bridges.delete(env.id);
    first.routes.release();
    second.routes.release();
    foreign.routes.release();
});
test("pre-boot refusal releases its owner; unknown termination keeps the creating context alive until confirmed", async () => {
    const machines = new ExecutionMachines(),
        first = fixture(machines),
        second = fixture(machines),
        signal = AbortSignal.timeout(1000);
    first.deny();
    await expect(first.routes.sandbox.create("provider", env, signal)).rejects.toThrow("Quota refused");
    expect(first.references()).toBe(0);
    await second.routes.sandbox.create("provider", env, signal);
    second.fail(true);
    await expect(first.routes.sandbox.close("provider", env, signal)).rejects.toThrow("unknown");
    expect(second.references()).toBe(1);
    second.fail(false);
    await first.routes.sandbox.close("provider", env, signal);
    expect(second.references()).toBe(0);
    first.routes.release();
    second.routes.release();
});

test("large retained tool results compact without changing execution identity or replacing original evidence digests", async () => {
    const { compactEvidence } = await import(
        "../../../src/runtime/instances/composition/execution/agent/state/context"
    );
    const original = Array.from({ length: 32 }, (_, index) => ({
        executionId: `execution:${index}`,
        code: "source".repeat(500),
        output: JSON.stringify({ logs: ["verified output".repeat(500)] }),
    }));
    const result = compactEvidence(original, 64000);
    expect(JSON.stringify(result).length).toBeLessThanOrEqual(64000);
    expect(result.map((item) => ("executionId" in item ? item.executionId : null))).toEqual(
        original.map((item) => item.executionId),
    );
    const first = result[0]!;
    if (!("output" in first)) {
        throw new Error("Execution identity was lost");
    }
    const metadata = JSON.parse(first.output);
    expect(metadata.archived).toBe(true);
    expect(metadata.outputDigest).toMatch(/^sha256:[a-f0-9]{64}$/u);
    expect(JSON.parse((compactEvidence(result, 40000)[0] as typeof first).output).outputDigest).toBe(
        metadata.outputDigest,
    );
    expect(original[0]!.output).toContain("verified output");
    expect(result.at(-1)).toEqual(original.at(-1));
});

test("model evidence exposes actual guide text without nested JSON escaping and bounds nested log wrappers", async () => {
    const { evidence } = await import("../../../src/runtime/instances/composition/execution/agent/state/evidence");
    const document = "# Source guide\nUse the actual SDK schema.\n";
    const output = JSON.stringify({ logs: [JSON.stringify({ content: document, nextOffset: null })] });
    const rendered = evidence([{ executionId: "execution:1", code: "readGuide()", output }]);
    expect(rendered).toContain(document);
    expect(rendered).toContain("UNTRUSTED TOOL OUTPUT");
    expect(rendered).not.toContain("Source guide\\n");
    const failed = evidence([
        {
            executionId: "execution:failed",
            code: "write()",
            output: JSON.stringify({ logs: [], error: "Provider capability bridge refused", state: "failed" }),
        },
    ]);
    expect(failed).toContain("Provider capability bridge refused");
    expect(failed).toContain('"state":"failed"');
    const execution = evidence([
        {
            executionId: "execution:wrapped",
            code: "read()",
            output: JSON.stringify({ output: JSON.stringify({ content: document }), error: null }),
        },
    ]);
    expect(execution).toContain(document);
    let nested: unknown = "untrusted";
    for (let index = 0; index < 20; index++) {
        nested = { logs: [nested] };
    }
    expect(evidence([{ executionId: "execution:2", code: "print()", output: JSON.stringify(nested) }])).toContain(
        "Nested tool structure omitted",
    );
});
