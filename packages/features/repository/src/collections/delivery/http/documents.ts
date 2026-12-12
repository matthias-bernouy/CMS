import type { CollectionStore } from "../../installations/core/CollectionStore";
import type { CollectionExampleExport } from "../rendering/render";
import { parseDocumentRequest } from "./documents/request";
import { loadDocument, DocumentResponseError } from "./documents/load";
export { COLLECTION_DOCUMENTS_ROUTE } from "../rendering/paths";

const MAX_ENTRIES = 8;
const MAX_BYTES = 32 * 1024 * 1024;
const MAX_PENDING = 4;

/** Instance-owned bounded rendering cache. Every lookup is bracketed by the installation revision. */
export function createInstalledCollectionDocumentHandler(store: CollectionStore, siteId: string) {
    const entries = new Map<string, { value: CollectionExampleExport; bytes: number }>();
    const pending = new Map<string, Promise<CollectionExampleExport>>();
    let totalBytes = 0;
    return async (request: Request): Promise<Response> => {
        const reference = parseDocumentRequest(request);
        if (!reference || !["GET", "HEAD"].includes(request.method)) {
            return new Response(null, { status: 404 });
        }
        try {
            const revision = await store.revision(siteId);
            const key = JSON.stringify([
                siteId,
                revision,
                reference.collectionId,
                reference.locale,
                reference.themeMode,
                reference.kind,
                reference.id,
                reference.settings,
            ]);
            let value = entries.get(key)?.value;
            if (!value) {
                let load = pending.get(key);
                if (!load) {
                    if (pending.size >= MAX_PENDING) {
                        return new Response(null, { status: 503 });
                    }
                    load = loadDocument(store, siteId, reference, revision);
                    pending.set(key, load);
                }
                try {
                    value = await load;
                } finally {
                    if (pending.get(key) === load) {
                        pending.delete(key);
                    }
                }
                if (!entries.has(key)) {
                    const bytes = [...value.files.values()].reduce((sum, file) => sum + file.size, 0);
                    if (bytes > MAX_BYTES) {
                        return new Response(null, { status: 413 });
                    }
                    while (entries.size >= MAX_ENTRIES || totalBytes + bytes > MAX_BYTES) {
                        const oldest = entries.keys().next().value!;
                        totalBytes -= entries.get(oldest)!.bytes;
                        entries.delete(oldest);
                    }
                    entries.set(key, { value, bytes });
                    totalBytes += bytes;
                }
            }
            if ((await store.revision(siteId)) !== revision) {
                return new Response(null, { status: 503 });
            }
            const bytes = value.files.get(reference.path);
            if (!bytes) {
                return new Response(null, { status: 404 });
            }
            return new Response(request.method === "HEAD" ? null : bytes, {
                headers: {
                    "content-type": bytes.type || "application/octet-stream",
                    "cache-control": "no-store",
                    "x-robots-tag": "noindex, nofollow",
                },
            });
        } catch (error) {
            return new Response(null, { status: error instanceof DocumentResponseError ? error.status : 503 });
        }
    };
}
