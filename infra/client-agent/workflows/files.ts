import { isDeepStrictEqual } from "node:util";
import type { Session } from "../fixture/session";
import type { UlviaClient } from "@bernouy/ulvia-client";
export type FileSnapshot = { fileId: string; name: string; size: number; visibility: string; mimeType: string };
export async function listFiles(client: UlviaClient): Promise<FileSnapshot[]> {
    const files: FileSnapshot[] = [];
    for (let offset = 0; offset < 1000; offset += 100) {
        const page = await client.call<{ items: FileSnapshot[] }>("ulvia/cms.files", "workspace.get", {
            offset,
            limit: 100,
        });
        files.push(...page.items);
        if (page.items.length < 100) {
            return files;
        }
    }
    throw new Error("File fixture listing exceeded its bound");
}
export function fileTotals(files: readonly FileSnapshot[]) {
    return {
        files: files.length,
        bytes: files.reduce((sum, file) => sum + file.size, 0),
        public: files.filter((file) => file.visibility === "public").length,
        json: files.filter((file) => file.mimeType === "application/json").length,
    };
}
export async function seedFiles(session: Session, prefix: string) {
    const before = await listFiles(session.client);
    for (let index = 0; index < 120; index++) {
        const json = index % 2 === 0;
        const bytes = new TextEncoder().encode(
            json ? JSON.stringify({ index, text: "x".repeat(index) }) : "x".repeat(index + 11),
        );
        const upload = await session.client.call<{ uploadId: string; uploadToken: string }>(
            "ulvia/cms.files",
            "workspace.upload.create",
            {
                filename: `${prefix}-${index}.${json ? "json" : "txt"}`,
                size: bytes.byteLength,
                contentType: json ? "application/json" : "text/plain",
                visibility: index % 3 === 0 ? "public" : "private",
            },
        );
        const description = await session.client.describe("ulvia/cms.files", "upload.write");
        await session.client.invoke(
            description,
            { uploadId: upload.uploadId, uploadToken: upload.uploadToken },
            { binary: new Blob([bytes]) },
        );
        await session.client.call("ulvia/cms.files", "workspace.upload.complete", { uploadId: upload.uploadId });
    }
    return { before, after: await listFiles(session.client) };
}
export function sameFiles(left: readonly FileSnapshot[], right: readonly FileSnapshot[]) {
    return isDeepStrictEqual(
        left.toSorted((a, b) => a.fileId.localeCompare(b.fileId)),
        right.toSorted((a, b) => a.fileId.localeCompare(b.fileId)),
    );
}

export async function cleanupFiles(session: Session, files: { before: FileSnapshot[]; after: FileSnapshot[] }) {
    for (const file of files.after) {
        if (!files.before.some((before) => before.fileId === file.fileId)) {
            await session.client.call("ulvia/cms.files", "workspace.files.delete", { fileId: file.fileId });
        }
    }
    if (!sameFiles(await listFiles(session.client), files.before)) {
        throw new Error("File cleanup did not restore its original snapshot");
    }
}
