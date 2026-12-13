import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { evidencePages, exportEvidence } from "../../../src/maintenance/execution/evidence";
import type { EvidencePage } from "@bernouy/agents/diagnostics";
const conversationId = crypto.randomUUID();
const content = JSON.stringify({ result: "verified" });
const digest = "sha256:" + createHash("sha256").update(content).digest("hex");
function page(after: number, through: number, limit = 50): EvidencePage {
    const end = Math.min(after + limit, through);
    return {
        through,
        gaps: 0,
        baselineCaptured: true,
        nextCursor: end === through ? null : end,
        items: Array.from({ length: end - after }, (_, i) => ({
            id: crypto.randomUUID(),
            sequence: after + i + 1,
            conversationId,
            runId: null,
            kind: "result",
            at: "now",
            traceId: "trace",
            invocationId: null,
            parentInvocationId: null,
            digest,
            byteLength: Buffer.byteLength(content),
            parts: 1,
            redacted: false,
        })),
    };
}
test("a diagnostic export walks past 16384 items with a stable cutoff and refuses missing or repeated pages", async () => {
    const through = 17001;
    async function read(load: (after: number) => EvidencePage) {
        let count = 0;
        for await (const items of evidencePages(page(0, through), conversationId, {
            page: async (after) => load(after),
        })) {
            count += items.length;
        }
        return count;
    }
    expect(await read((after) => page(after, through))).toBe(through);
    await expect(read(() => page(0, through))).rejects.toThrow("binding");
    await expect(read(() => ({ ...page(0, through), nextCursor: null }))).rejects.toThrow("Incomplete");
    await expect(read(() => page(0, through + 1))).rejects.toThrow("coverage");
    await expect(read(() => ({ ...page(0, through), nextCursor: 0 }))).rejects.toThrow("progress");
});
test("streamed manifests retain exact evidence metadata, digests and distinct traces", async () => {
    const path = await mkdtemp(join(tmpdir(), "agent-export-"));
    try {
        await mkdir(join(path, "evidence"));
        const result = await exportEvidence(
            path,
            page(0, 4),
            { format: "test", conversationId },
            {
                page: async (after) => page(after, 4, 2),
                part: async (evidenceId, part) => ({
                    evidenceId,
                    part,
                    total: 1,
                    encoding: "utf8-json",
                    content,
                    digest,
                }),
            },
        );
        expect(result).toEqual({ count: 4, bytes: 4 * Buffer.byteLength(content) });
        const manifest = await Bun.file(join(path, "manifest.json")).json();
        expect(manifest.records).toHaveLength(4);
        expect(manifest.traceIds).toEqual(["trace"]);
        expect(await Bun.file(join(path, "evidence", manifest.records[3].id + ".json")).text()).toBe(content);
    } finally {
        await rm(path, { recursive: true, force: true });
    }
});
