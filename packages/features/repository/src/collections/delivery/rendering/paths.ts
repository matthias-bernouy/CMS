import { createHash } from "node:crypto";
export const COLLECTION_DOCUMENTS_ROUTE = "/_content/collection-documents";
export function collectionDocumentPath(
    collectionId: string,
    locale: string,
    themeMode: "light" | "dark",
    kind: "examples" | "presentations",
    id: string,
    previewId = "document",
): string {
    return `${COLLECTION_DOCUMENTS_ROUTE}/${[collectionId, locale, themeMode, kind, id, ...(kind === "presentations" ? ["presentations"] : []), `${documentFileId(kind, id)}--${previewId}.html`].map(encodeURIComponent).join("/")}`;
}

/** Valid Bloc identities can exceed the filesystem's per-segment limit. */
export function documentFileId(kind: "examples" | "presentations", id: string): string {
    return kind === "presentations" && id.length > 200
        ? `presentation-${createHash("sha256").update(id).digest("hex")}`
        : id;
}
export function blocScriptPath(id: string): string {
    const filename = id.length > 200 ? `bloc-${createHash("sha256").update(id).digest("hex")}` : id;
    return `blocs/${filename}.js`;
}
