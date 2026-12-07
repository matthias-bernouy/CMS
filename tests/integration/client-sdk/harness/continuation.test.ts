import { expect, test } from "bun:test";
import { mkdtemp, writeFile, rm, symlink, lstat, readFile, mkdir } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { prepareWorkerWorkspace } from "../../../../infra/client-agent/runner/sandbox/workspace";
import { readCheckpoint } from "../../../../infra/client-agent/continuation/checkpoint";
import { checkpointReceipt, partialReceipt, phaseOneAnswer } from "../../../../infra/client-agent/continuation/score";

test("retained worker runtime paths cannot redirect host writes or checkpoint reads through links", async () => {
    const root = await mkdtemp(join(tmpdir(), "ulvia-resume-"));
    const workspace = join(root, "workspace");
    const outside = join(root, "outside");
    await mkdir(workspace);
    await mkdir(outside);
    const protectedFile = join(outside, "protected.json");
    await writeFile(protectedFile, "protected");
    try {
        await symlink(protectedFile, join(workspace, "package.json"));
        await symlink(outside, join(workspace, "node_modules"));
        await symlink(outside, join(workspace, ".connection"));
        await symlink(protectedFile, join(workspace, "checkpoint.json"));
        await expect(readCheckpoint(join(workspace, "checkpoint.json"))).rejects.toThrow();
        await prepareWorkerWorkspace(workspace, true);
        expect(await readFile(protectedFile, "utf8")).toBe("protected");
        expect((await lstat(join(workspace, "package.json"))).isSymbolicLink()).toBe(false);
        expect((await lstat(join(workspace, ".connection"))).isSymbolicLink()).toBe(false);
        await rm(join(workspace, "checkpoint.json"));
        await writeFile(join(workspace, "checkpoint.json"), "x".repeat(65537));
        await expect(readCheckpoint(join(workspace, "checkpoint.json"))).rejects.toThrow("bounded");
        await writeFile(join(workspace, "checkpoint.json"), "{}");
        expect(await readCheckpoint(join(workspace, "checkpoint.json"))).toBe("{}");
        await symlink(outside, join(root, "alias"));
        await expect(prepareWorkerWorkspace(join(root, "alias"), true)).rejects.toThrow("real directory");
    } finally {
        await rm(root, { recursive: true, force: true });
    }
});
test("handoff oracles reject repeated writes, false receipts, malformed state and saved credentials", () => {
    const originals = [
        { id: "one", revision: 1, description: "" },
        { id: "two", revision: 1, description: "" },
    ];
    const partial = [
        { id: "one", revision: 2, description: "Batch reviewed", preserved: true },
        { id: "two", revision: 1, description: "", preserved: true },
    ];
    expect(partialReceipt(originals, partial, ["one"])).toBe(true);
    expect(partialReceipt(originals, [{ ...partial[0]!, revision: 3 }, partial[1]!], ["one"])).toBe(false);
    expect(partialReceipt(originals, [{ ...partial[0]!, preserved: false }, partial[1]!], ["one"])).toBe(false);
    const state = { completedIds: ["one"], remainingIds: ["two"], description: "Batch reviewed" };
    expect(checkpointReceipt(JSON.stringify(state), "secret", ["one"], ["two"])).toBe(true);
    expect(checkpointReceipt(JSON.stringify({ ...state, token: "secret" }), "secret", ["one"], ["two"])).toBe(false);
    expect(checkpointReceipt(JSON.stringify({ ...state, remainingIds: ["one"] }), "secret", ["one"], ["two"])).toBe(
        false,
    );
    expect(phaseOneAnswer({ status: "completed", resultJson: '{"completed":6,"remaining":6}' })).toBe(true);
    expect(phaseOneAnswer({ status: "completed", resultJson: '{"completed":12,"remaining":0}' })).toBe(false);
});
