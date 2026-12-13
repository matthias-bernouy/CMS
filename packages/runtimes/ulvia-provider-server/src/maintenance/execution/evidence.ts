import { createHash } from "node:crypto";
import { open, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { EvidencePage, EvidencePart } from "@bernouy/agents/diagnostics";

type Item = EvidencePage["items"][number];
type Source = {
    page(after: number): Promise<EvidencePage>;
    part(evidenceId: string, part: number): Promise<EvidencePart>;
};

async function loadItem(item: Item, source: Source) {
    let content = "";
    if (item.parts < 1 || item.parts > 129 || item.byteLength > 8 * 1024 ** 2) {
        throw new Error("Evidence item exceeds its admitted export bound");
    }
    for (let part = 0; part < item.parts; part++) {
        const value = await source.part(item.id, part);
        if (
            value.evidenceId !== item.id ||
            value.part !== part ||
            value.total !== item.parts ||
            `sha256:${createHash("sha256").update(value.content).digest("hex")}` !== value.digest
        ) {
            throw new Error("Evidence part integrity mismatch");
        }
        content += value.content;
    }
    if (
        Buffer.byteLength(content) !== item.byteLength ||
        `sha256:${createHash("sha256").update(content).digest("hex")}` !== item.digest
    ) {
        throw new Error("Evidence integrity mismatch");
    }
    JSON.parse(content);

    return content;
}

/** Bound traversal to the admitted watermark. Only the current page and item are hydrated. */
export async function* evidencePages(head: EvidencePage, conversationId: string, source: Pick<Source, "page">) {
    let after = 0,
        count = 0;
    for (;;) {
        const page = await source.page(after);
        if (page.through !== head.through || page.gaps !== head.gaps) {
            throw new Error("Evidence coverage changed during export");
        }
        let last = after;
        for (const item of page.items) {
            if (item.conversationId !== conversationId || item.sequence <= last || item.sequence > head.through) {
                throw new Error("Evidence page binding mismatch");
            }
            last = item.sequence;
            count++;
        }
        yield page.items;
        if (page.nextCursor === null) {
            if (count !== head.through - head.gaps) {
                throw new Error("Incomplete evidence export");
            }
            return;
        }
        if (page.nextCursor !== last || last <= after || last >= head.through) {
            throw new Error("Evidence cursor made no progress");
        }
        after = last;
    }
}

export async function exportEvidence(
    staging: string,
    head: EvidencePage,
    metadata: { conversationId: string; format: string },
    source: Source,
) {
    const file = await open(join(staging, "manifest.json"), "wx", 0o600);
    const traces = new Set<string>();
    let bytes = 0,
        count = 0;
    try {
        await file.writeFile(JSON.stringify(metadata).slice(0, -1) + ',"records":[');
        for await (const items of evidencePages(head, metadata.conversationId, source)) {
            const page: string[] = [];
            for (const item of items) {
                const content = await loadItem(item, source);
                await writeFile(join(staging, "evidence", item.id + ".json"), content, { mode: 0o600, flag: "wx" });
                bytes += item.byteLength;
                if (!Number.isSafeInteger(bytes)) {
                    throw new Error("Invalid evidence byte count");
                }
                if (item.traceId) {
                    traces.add(item.traceId);
                }
                page.push(JSON.stringify(item));
            }
            if (page.length) {
                await file.writeFile((count ? "," : "") + page.join(","));
                count += page.length;
            }
        }
        await file.writeFile('],"bytes":' + bytes + ',"traceIds":[');
        let first = true;
        for (const trace of traces) {
            await file.writeFile((first ? "" : ",") + JSON.stringify(trace));
            first = false;
        }
        await file.writeFile("]}");
    } finally {
        await file.close();
    }
    return { bytes, count };
}
