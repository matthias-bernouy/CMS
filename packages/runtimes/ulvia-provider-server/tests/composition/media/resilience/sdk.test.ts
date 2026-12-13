import { expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import {
    workspaceExecutionCode,
    workspaceLogicalCode,
} from "../../../../src/runtime/instances/composition/execution/agent/media/executionCode";
const directory = new URL(
    "../../../../src/runtime/instances/composition/execution/agent/media/executionCode/",
    import.meta.url,
);
const source = await readFile(new URL("workspace.mjs", directory), "utf8");
const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;

test("a prior exact trusted preamble is recoverable, while forged or partial prefixes remain untouched", async () => {
    const code = "await changeOnce()";
    expect(workspaceLogicalCode(workspaceExecutionCode(code))).toBe(code);
    const previous = await readFile(new URL("legacy-v2.mjs", directory), "utf8");
    const old = `/* Ulvia workspace file SDK v2: trusted host preamble. */\n{\n${previous}\n}\n/* Ulvia user task begins. */\n${code}`;
    expect(workspaceLogicalCode(old)).toBe(code);
    const forged = old.replace("const base", "const hostile");
    expect(workspaceLogicalCode(forged)).toBe(forged);
    expect(workspaceLogicalCode(old.slice(1))).toBe(old.slice(1));
});
test("parallel file requests serialize before allocation, release after failure and bound pending transfers", async () => {
    let active = 0,
        peak = 0,
        released = 0,
        begins = 0,
        plain = 0;
    let unblock!: () => void;
    const barrier = new Promise<void>((resolve) => {
        unblock = resolve;
    });
    const global = {
        ulvia: {
            artifact: async (_metadata: unknown, request: { action: string }) => {
                if (request.action === "begin") {
                    active++;
                    peak = Math.max(peak, active);
                    begins++;
                    if (begins === 1) {
                        await barrier;
                    }
                    return { id: "private", chunkBytes: 65536 };
                }
                if (request.action === "release") {
                    active--;
                    released++;
                }
                if (request.action === "commit" && begins === 1) {
                    throw new Error("First upload refused");
                }
                return { saved: true };
            },
            call: async () => {
                plain++;
                return "metadata";
            },
        },
    };
    const fs = { lstat: async () => ({ isFile: () => true, size: 3 }), readFile: async () => Buffer.from("abc") };
    const path = await import("node:path");
    await new AsyncFunction(
        "globalThis",
        "Bun",
        "load",
        source.replaceAll('import("node:fs/promises")', 'load("fs")').replaceAll('import("node:path")', 'load("path")'),
    )(global, Bun, async (id: string) => (id === "fs" ? fs : path));
    const sdk = global.ulvia as typeof global.ulvia & { attachFile: (path: string) => Promise<unknown> };
    const results = Promise.allSettled(Array.from({ length: 33 }, () => sdk.attachFile("/workspace/photo.png")));
    expect(await sdk.call()).toBe("metadata");
    expect(plain).toBe(1);
    unblock();
    const settled = await results;
    expect(settled.filter((x) => x.status === "fulfilled")).toHaveLength(31);
    expect(settled.filter((x) => x.status === "rejected")).toHaveLength(2);
    expect(peak).toBe(1);
    expect(active).toBe(0);
    expect(released).toBe(32);
});
