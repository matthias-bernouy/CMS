import type { SourceScope } from "@bernouy/ulvia-sources/runtime";
import { assertSourceScope, parseSourceInstallationReference } from "@bernouy/ulvia-sources/runtime";
import { isResourceId, canonicalizeIJson, parseStrictJson } from "@bernouy/ulvia-sources/language/protocol";
import type { SourceInstallationPageInput } from "../interfaces/installations";
import { captured, object, referenceKey } from "./state";

export function sourceInstallationPage(scope: SourceScope, value: SourceInstallationPageInput) {
    assertSourceScope(scope, scope);
    const input = object(captured(value, 4096), ["limit", "after", "sourceId"]);
    const limit = input.limit;
    if (
        !Number.isSafeInteger(limit) ||
        (limit as number) < 1 ||
        (limit as number) > 100 ||
        (input.sourceId !== undefined && !isResourceId(input.sourceId))
    ) {
        throw new TypeError("Invalid Source installation page");
    }
    const sourceId = input.sourceId as string | undefined;
    let after: string | undefined;
    if (input.after !== undefined) {
        if (typeof input.after !== "string" || input.after.length > 2048 || !/^[A-Za-z0-9_-]+$/u.test(input.after)) {
            throw new TypeError("Invalid Source installation cursor");
        }
        const bytes = Buffer.from(input.after, "base64url");
        if (bytes.toString("base64url") !== input.after) {
            throw new TypeError("Noncanonical Source installation cursor");
        }
        const cursor = object(parseStrictJson(bytes, 1536, 8), ["format", "instanceId", "siteId", "sourceId", "key"]);
        if (
            cursor.format !== "ulvia-source-installations-page/v1" ||
            cursor.instanceId !== scope.instanceId ||
            cursor.siteId !== scope.siteId ||
            cursor.sourceId !== (sourceId ?? null) ||
            typeof cursor.key !== "string"
        ) {
            throw new TypeError("Source installation cursor belongs to another query");
        }
        const parts = cursor.key.split("\0");
        if (parts.length !== 4) {
            throw new TypeError("Invalid Source installation cursor coordinate");
        }
        const reference = parseSourceInstallationReference({
            instanceId: parts[0],
            siteId: parts[1],
            sourceId: parts[2],
            installationId: parts[3],
        });
        assertSourceScope(reference, scope);
        if (sourceId && reference.sourceId !== sourceId) {
            throw new TypeError("Source installation cursor filter mismatch");
        }
        after = referenceKey(reference);
    }
    return {
        limit: limit as number,
        sourceId,
        after,
        cursor: (key: string) =>
            Buffer.from(
                canonicalizeIJson({
                    format: "ulvia-source-installations-page/v1",
                    ...scope,
                    sourceId: sourceId ?? null,
                    key,
                }),
            ).toString("base64url"),
    };
}
