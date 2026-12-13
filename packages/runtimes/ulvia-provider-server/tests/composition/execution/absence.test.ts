import type { ExecutionProfile } from "../../../src/runtime/instances/composition/execution/profile";
import { expect, test } from "bun:test";
import { MicrovmJavascript } from "../../../src/runtime/instances/composition/execution/microvm/javascript";
const profile: ExecutionProfile["javascript"] & { hostId: string } = {
    hostId: "fixture-host",
    root: "/unused",
    rootfs: "/unused/rootfs",
    workspaceTemplate: "/unused/workspace",
    directory: "/unused/state",
    launcherImage: `image@sha256:${"a".repeat(64)}`,
    guestMemoryMiB: 256,
    hostMemoryMiB: 768,
    cpus: 1,
    processes: 64,
    maximumFileBytes: 1024 ** 3,
    maximumMachines: 1,
};
test("an empty supervisor cannot certify termination of another incarnation's compute", async () => {
    const js = new MicrovmJavascript(profile, async () => {
        throw new Error("No bridge should execute");
    });
    const environment = {
        id: crypto.randomUUID(),
        epoch: 1,
        state: "active" as const,
        profileRef: "javascript",
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
    };
    await expect(js.close("owner", environment, AbortSignal.timeout(1000))).rejects.toThrow("unconfirmed");
    await js.stop();
});
