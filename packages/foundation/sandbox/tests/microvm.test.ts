import { expect, spyOn, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnVmm } from "../src/firecracker/process";
import { snapshotMicrovm } from "../src/firecracker/launch";

test("VMM snapshot requests can outlive the short API budget while ordinary requests stay bounded", async () => {
    const root = await mkdtemp(join(tmpdir(), "vmm-api-"));
    const ended = Promise.withResolvers<number>();
    let output: ReadableStreamDefaultController<Uint8Array>;
    let listener: ReturnType<typeof Bun.listen> | undefined;
    let socketTimer: ReturnType<typeof setTimeout>;
    let clockReads = 0;
    const wallClock = spyOn(Date, "now").mockImplementation(() => (clockReads++ === 0 ? 0 : 20_000));
    const fake = {
        pid: 1,
        exitCode: null as number | null,
        stdin: { async write() {}, end() {} },
        stdout: new ReadableStream<Uint8Array>({
            start(controller) {
                output = controller;
            },
        }),
        exited: ended.promise,
        kill() {
            fake.exitCode = 0;
            output.close();
            ended.resolve(0);
        },
    };
    const spawn = spyOn(Bun, "spawn").mockImplementation(() => {
        socketTimer = setTimeout(() => {
            listener = Bun.listen({ unix: join(root, "api.sock"), socket: { data() {} } });
        }, 25);
        return fake as never;
    });
    const budgets: number[] = [];
    const timeout = AbortSignal.timeout.bind(AbortSignal);
    const clock = spyOn(AbortSignal, "timeout").mockImplementation((milliseconds) => {
        budgets.push(milliseconds);
        return timeout(milliseconds === 10_000 ? 1 : 100);
    });
    const request = spyOn(globalThis, "fetch").mockImplementation(async (_url, init) => {
        await new Promise<void>((resolve, reject) => {
            const timer = setTimeout(resolve, 10);
            init!.signal!.addEventListener(
                "abort",
                () => {
                    clearTimeout(timer);
                    reject(init!.signal!.reason);
                },
                { once: true },
            );
        });
        return new Response(null, { status: 204 });
    });
    let vm: Awaited<ReturnType<typeof spawnVmm>> | undefined;
    try {
        vm = await spawnVmm(root, join(root, "vm.log"), root);
        await expect(vm.api("PATCH", "/vm", { state: "Paused" })).rejects.toThrow();
        await vm.api("PUT", "/snapshot/create", {}, 180_000);
        expect(budgets).toEqual([10_000, 180_000]);
    } finally {
        await vm?.close();
        request.mockRestore();
        clock.mockRestore();
        spawn.mockRestore();
        clearTimeout(socketTimer!);
        listener?.stop(true);
        wallClock.mockRestore();
        await rm(root, { recursive: true, force: true });
    }
});
test("full snapshots assign the longer budget only to the expensive VMM operation", async () => {
    const calls: unknown[][] = [];
    const vm = {
        api: async (...args: unknown[]) => {
            calls.push(args);
        },
    } as unknown as Parameters<typeof snapshotMicrovm>[0];
    const options = { snapshotOutput: "/snapshot-output" } as Parameters<typeof snapshotMicrovm>[1];
    await snapshotMicrovm(vm, options, false);
    expect(calls[0]).toEqual(["PATCH", "/vm", { state: "Paused" }]);
    expect(calls[1]).toEqual([
        "PUT",
        "/snapshot/create",
        {
            snapshot_type: "Full",
            snapshot_path: "/snapshot-output/state.snapshot",
            mem_file_path: "/snapshot-output/memory.snapshot",
        },
        180_000,
    ]);
});
