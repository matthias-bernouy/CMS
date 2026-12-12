import { isResourceId } from "@bernouy/ulvia-sources/language/protocol";
import { isReleaseDigest } from "@bernouy/ulvia-sources/language";
import { parseSemVer } from "@bernouy/ulvia-sources/language/validation";
import type { ReleaseDigest } from "@bernouy/ulvia-sources/language";

/** Undefined selects the host report; null refuses any path outside bounded exact Source metadata. */
export function parseProviderReportPath(
    path: string,
): Readonly<{ sourceId: string; version: string; digest: ReleaseDigest }> | null | undefined {
    if (path === "/ulvia/report") {
        return undefined;
    }
    if (!path.startsWith("/ulvia/report?") || path.length > 2048) {
        return null;
    }
    try {
        const url = new URL(path, "https://metadata.invalid");
        const query = url.searchParams;
        const sourceId = query.get("sourceId");
        const version = query.get("version");
        const digest = query.get("digest");
        if (
            url.hash ||
            query.size !== 3 ||
            !sourceId ||
            !isResourceId(sourceId) ||
            !version ||
            version.length > 128 ||
            !digest ||
            !isReleaseDigest(digest)
        ) {
            return null;
        }
        parseSemVer(version, "$.source.version");
        return { sourceId, version, digest };
    } catch {
        return null;
    }
}
