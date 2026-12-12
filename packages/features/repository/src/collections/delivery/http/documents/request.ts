import { isResourceId } from "@bernouy/ulvia-sources/language/protocol";
import { COLLECTION_DOCUMENTS_ROUTE } from "../../rendering/paths";
import { parseExampleSettingOverrides, type ExampleSettingOverrides } from "../../rendering/controls";
export type DocumentRequest = {
    collectionId: string;
    locale: string;
    themeMode: "light" | "dark";
    kind: "examples" | "presentations";
    id: string;
    path: string;
    settings: ExampleSettingOverrides;
};
export function parseDocumentRequest(request: Request): DocumentRequest | null {
    const url = new URL(request.url);
    const pathname = url.pathname;
    const prefix = `${COLLECTION_DOCUMENTS_ROUTE}/`;
    if (!pathname.startsWith(prefix)) {
        return null;
    }
    try {
        const [collectionId, locale, themeMode, kind, id, ...segments] = pathname
            .slice(prefix.length)
            .split("/")
            .map(decodeURIComponent);
        if (
            !collectionId ||
            !isResourceId(collectionId) ||
            !locale ||
            Intl.getCanonicalLocales(locale)[0] !== locale ||
            !["light", "dark"].includes(themeMode!) ||
            !["examples", "presentations"].includes(kind!) ||
            !id ||
            !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,511}$/.test(id) ||
            segments.length === 0 ||
            segments.some((segment) => !/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(segment))
        ) {
            return null;
        }
        const settings = parseExampleSettingOverrides(url.searchParams.get("settings"));
        if (
            [...url.searchParams.keys()].some((key) => key !== "settings") ||
            (kind === "presentations" && Object.keys(settings).length)
        ) {
            return null;
        }
        return { collectionId, locale, themeMode, kind, id, path: segments.join("/"), settings } as DocumentRequest;
    } catch {
        return null;
    }
}
