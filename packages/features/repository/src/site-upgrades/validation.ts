import { canonicalIJsonBytes, canonicalizeIJson, catalogueRevision } from "@bernouy/ulvia-sources/language/protocol";
import type { UninstallationIssue, SiteUpgradeIntent, SiteUpgradeStorage } from "./interfaces";

export function validateUpgradeIntent(intent: SiteUpgradeIntent<unknown>): void {
    if (canonicalIJsonBytes(intent, 64).byteLength > 8 * 1024 * 1024) {
        throw new TypeError("Site upgrade intent exceeds its byte limit");
    }
    if (
        ![intent.id, intent.planDigest, intent.sourceStateDigest, intent.targetStateDigest].every((value) =>
            /^sha256:[0-9a-f]{64}$/.test(value),
        ) ||
        !intent.siteId ||
        intent.siteId.length > 128 ||
        !/^[a-z][a-z0-9-]{0,63}$/.test(intent.kind) ||
        !Number.isSafeInteger(intent.expectedRevision) ||
        intent.expectedRevision < 0 ||
        intent.status !== "prepared"
    ) {
        throw new TypeError("Invalid site upgrade intent");
    }
}
export function sameUpgradeIntent(a: SiteUpgradeIntent<unknown>, b: SiteUpgradeIntent<unknown>): boolean {
    const { createdAt: _a, status: _statusA, ...left } = a;
    const { createdAt: _b, status: _statusB, ...right } = b;
    return canonicalizeIJson(left) === canonicalizeIJson(right);
}

export function refuseUninstallation(issues: readonly UninstallationIssue[]): never {
    throw Object.assign(new Error("The resource is still used or its usage inventory is incomplete"), {
        code: "uninstallation_blocked",
        status: 409,
        issues: issues.slice(0, 1024).map(({ code, location, message }) => ({
            code: code.slice(0, 96),
            location: location.slice(0, 4096),
            message: message.slice(0, 4096),
        })),
        issueCount: issues.length,
    });
}

/** Preserve terminal receipts while allowing a fresh attempt after a pre-commit cancellation. */
export async function uninstallationAttempt<T>(storage: SiteUpgradeStorage, siteId: string, id: string, kind: string) {
    for (let attempt = 0; attempt < 32; attempt++) {
        const intent = await storage.get<T>(siteId, id, kind);
        if (intent?.status !== "cancelled") {
            return { id, intent };
        }
        id = await catalogueRevision({ cancelled: id, action: "uninstall" });
    }
    throw Object.assign(new Error("Too many cancelled removal attempts for this resource revision"), {
        status: 409,
        code: "revision_conflict",
    });
}
