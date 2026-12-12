import { open } from "node:fs/promises";
import { constants } from "node:fs";
import { join } from "node:path";
import { parseStrictJson } from "@bernouy/ulvia-sources/language/protocol";
import type { RepositoryNamespaceCredential } from "../../publication/transport/credentials";
import type { RepositoryBuildReference, RepositoryPublicationTracking } from "../../publication/types";
import { RepositoryRequestError } from "../../core/errors";
import { writeRecord } from "../preparations/record";

const UUID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/u;

/** A preparation's exact pending remote build survives process loss without persisting its PAT. */
export function publicationBuildTracking(
    path: string,
    digest: string,
    credential: RepositoryNamespaceCredential,
): RepositoryPublicationTracking {
    const binding = {
        schema: "ulvia.collection-build.v1",
        digest,
        origin: credential.origin,
        repositoryId: credential.repositoryId,
        namespace: credential.namespace,
        namespaceRevision: credential.revision,
    };
    return {
        async read() {
            const file = join(path, "remote-build.json");
            const bytes = await readBuildRecord(file);
            if (!bytes) {
                return null;
            }
            let value: unknown;
            try {
                value = parseStrictJson(bytes, 4096, 8);
            } catch {
                throw invalid();
            }
            if (!value || typeof value !== "object" || Array.isArray(value)) {
                throw invalid();
            }
            const record = value as Record<string, unknown>;
            if (
                Object.keys(record).length !== Object.keys(binding).length + 3 ||
                Object.entries(binding).some(([key, expected]) => record[key] !== expected) ||
                typeof record.uploadId !== "string" ||
                !UUID.test(record.uploadId) ||
                typeof record.commandKey !== "string" ||
                !UUID.test(record.commandKey) ||
                (record.operationId !== null &&
                    (typeof record.operationId !== "string" || !UUID.test(record.operationId)))
            ) {
                throw invalid();
            }
            return {
                uploadId: record.uploadId,
                operationId: record.operationId,
                commandKey: record.commandKey,
            } as RepositoryBuildReference;
        },
        async write(reference) {
            if (
                !UUID.test(reference.uploadId) ||
                !UUID.test(reference.commandKey) ||
                (reference.operationId !== null && !UUID.test(reference.operationId))
            ) {
                throw invalid();
            }
            await writeRecord(path, "remote-build.json", { ...binding, ...reference });
        },
    };
}

function invalid() {
    return new RepositoryRequestError(
        "REJECTED",
        "The saved Repository build is invalid or belongs to different content, ownership or Repository. Prepare the exact sources again before publishing.",
    );
}

async function readBuildRecord(path: string): Promise<Uint8Array | null> {
    const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW).catch((error: NodeJS.ErrnoException) => {
        if (error.code === "ENOENT") {
            return null;
        }
        if (error.code === "ELOOP") {
            throw invalid();
        }
        throw error;
    });
    if (!file) {
        return null;
    }
    try {
        const info = await file.stat();
        if (!info.isFile() || info.size > 4096) {
            throw invalid();
        }
        const bytes = Buffer.alloc(4097);
        let length = 0;
        while (length < bytes.length) {
            const part = await file.read(bytes, length, bytes.length - length, length);
            if (!part.bytesRead) {
                break;
            }
            length += part.bytesRead;
        }
        if (length > 4096) {
            throw invalid();
        }
        return bytes.subarray(0, length);
    } finally {
        await file.close();
    }
}
