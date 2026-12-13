import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readExecutionProfile } from "../../../src/runtime/instances/composition/execution/profile";
test("Pi is an explicit instance opt-in with no default activation or fallback for malformed profiles", async () => {
    const root = await mkdtemp(join(tmpdir(), "ulvia-pi-profile-"));
    try {
        const disk = join(root, "template");
        await Bun.write(disk, "fixture");
        const machine = {
            root,
            rootfs: disk,
            workspaceTemplate: disk,
            directory: root,
            launcherImage: `launcher@sha256:${"a".repeat(64)}`,
            guestMemoryMiB: 256,
            hostMemoryMiB: 512,
            cpus: 1,
            processes: 64,
            maximumFileBytes: 1048576,
            maximumMachines: 1,
        };
        const base = {
            hostStateDirectory: root,
            javascript: machine,
            models: [
                {
                    ref: "fixture",
                    name: "Fixture",
                    model: "fixture",
                    kind: "codex-development",
                    directory: root,
                    maximumOutputTokens: 1024,
                },
            ],
            agentModelRef: "fixture",
            maximumAgentSeconds: 30,
            workspacesFile: disk,
        };
        const file = join(root, "profile.json");
        await Bun.write(
            file,
            JSON.stringify({
                ...base,
                format: "execution-profile/v4",
                piInstances: [`instance:${crypto.randomUUID()}`],
            }),
        );
        expect((await readExecutionProfile(file)).format).toBe("execution-profile/v4");
        const valid = {
            ...base,
            format: "execution-profile/v4",
            piInstances: [`instance:${crypto.randomUUID()}`],
            maximumInferenceSeconds: 600,
            diagnostics: { enabled: true, maximumConversationBytes: 128 * 1024 ** 2 },
        };
        await Bun.write(file, JSON.stringify(valid));
        expect((await readExecutionProfile(file)).maximumInferenceSeconds).toBe(600);
        for (const maximumInferenceSeconds of [0, 1801, 1.5]) {
            await Bun.write(file, JSON.stringify({ ...valid, maximumInferenceSeconds }));
            await expect(readExecutionProfile(file)).rejects.toThrow();
        }
        await Bun.write(
            file,
            JSON.stringify({ ...valid, diagnostics: { enabled: true, maximumConversationBytes: -1 } }),
        );
        await expect(readExecutionProfile(file)).rejects.toThrow();

        await Bun.write(file, JSON.stringify({ ...base, format: "execution-profile/v4" }));
        await expect(readExecutionProfile(file)).rejects.toThrow();
        await Bun.write(
            file,
            JSON.stringify({ ...base, format: "execution-profile/v4", piInstances: ["foreign-provider"] }),
        );
        await expect(readExecutionProfile(file)).rejects.toThrow();
        await Bun.write(file, JSON.stringify({ ...base, format: "execution-profile/v2" }));
        await expect(readExecutionProfile(file)).rejects.toThrow();
        await Bun.write(file, JSON.stringify({ ...valid, browser: machine }));
        await expect(readExecutionProfile(file)).rejects.toThrow();
        await Bun.write(file, JSON.stringify({ ...valid, piInstances: [] }));
        expect((await readExecutionProfile(file)).piInstances).toEqual([]);
    } finally {
        await rm(root, { recursive: true, force: true });
    }
});
