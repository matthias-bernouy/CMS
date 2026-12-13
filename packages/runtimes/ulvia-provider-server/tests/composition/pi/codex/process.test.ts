import { expect, spyOn, test } from "bun:test";
import { structuredCompletion } from "../../../../src/runtime/instances/composition/execution/inference/codex";
import { CodexModelFailure } from "../../../../src/runtime/instances/composition/execution/inference/codexResult";
test("the job signal stops a Codex child even when it exits zero, with an explicit timeout diagnostic", async () => {
    const exited = Promise.withResolvers<number>();
    const output = Promise.withResolvers<void>();
    const diagnostics: unknown[] = [];
    const kills: string[] = [];
    const fake = {
        exitCode: null as number | null,
        stdin: { async write() {}, end() {} },
        stdout: new ReadableStream<Uint8Array>({
            async start(controller) {
                controller.enqueue(new TextEncoder().encode('{"type":"turn.started"}\n'));
                await output.promise;
                controller.close();
            },
        }),
        stderr: new ReadableStream<Uint8Array>({
            start(controller) {
                controller.close();
            },
        }),
        exited: exited.promise,
        kill(signal: string) {
            kills.push(signal);
            fake.exitCode = 0;
            output.resolve();
            exited.resolve(0);
        },
    };
    const spawn = spyOn(Bun, "spawn").mockImplementation(() => fake as never);
    const controller = new AbortController();
    const result = structuredCompletion(
        { root: "/tmp", model: "fixture" },
        "fixture",
        controller.signal,
        "/tmp/schema",
        [],
        (details) => diagnostics.push(details),
    );
    controller.abort(new DOMException("Job deadline", "TimeoutError"));
    try {
        await expect(result).rejects.toBeInstanceOf(CodexModelFailure);
        expect(kills).toEqual(["SIGTERM"]);
        expect(diagnostics).toMatchObject([{ reason: "timeout", exitCode: 0, stderrBytes: 0 }]);
        expect(JSON.stringify(diagnostics)).not.toContain("fixture");
    } finally {
        spawn.mockRestore();
    }
});
test("caller cancellation is distinguished from timeout and never accepted as a completed response", async () => {
    const exited = Promise.withResolvers<number>();
    const stopped = Promise.withResolvers<void>();
    const diagnostics: unknown[] = [];
    const child = {
        exitCode: null as number | null,
        stdin: { async write() {}, end() {} },
        stdout: new ReadableStream<Uint8Array>({
            async start(controller) {
                await stopped.promise;
                controller.close();
            },
        }),
        stderr: new ReadableStream<Uint8Array>({
            start(controller) {
                controller.close();
            },
        }),
        exited: exited.promise,
        kill() {
            child.exitCode = 0;
            stopped.resolve();
            exited.resolve(0);
        },
    };
    const spawn = spyOn(Bun, "spawn").mockImplementation(() => child as never);
    const controller = new AbortController();
    const result = structuredCompletion(
        { root: "/tmp", model: "fixture" },
        "fixture",
        controller.signal,
        "/tmp/schema",
        [],
        (details) => diagnostics.push(details),
    );
    controller.abort();
    try {
        await expect(result).rejects.toThrow("interrupted");
        expect(diagnostics).toMatchObject([{ reason: "interrupted", exitCode: 0 }]);
    } finally {
        spawn.mockRestore();
    }
});
