import { RepositoryRequestError } from "./errors";
import { publicationDiagnosticSchema } from "repository/application/schemas/publicationDiagnostic";
import type { PublicationDiagnostic } from "repository/application/schemas/publicationDiagnostic";
import type { RepositoryRefusalResponse } from "./errors";

const MESSAGES = {
    invalid_sources: "The collection source snapshot is invalid. Correct the reported source and prepare again.",
    compilation_failed:
        "The Repository could not compile the collection. Correct the reported source and prepare again.",
    validation_failed:
        "The Repository refused the collection's validation. Correct the reported rule and prepare again.",
    build_mismatch:
        "The Repository build differs from the reviewed preparation. Compare the compiler versions and catalogue pins before preparing again.",
} as const;

export function readPublicationDiagnostic(value: unknown): PublicationDiagnostic | undefined {
    const parsed = publicationDiagnosticSchema.safeParse(value);
    if (!parsed.success || new TextEncoder().encode(JSON.stringify(parsed.data)).byteLength > 3072) {
        return undefined;
    }
    const diagnostic = parsed.data;
    const digests = [diagnostic.expectedDigest, diagnostic.actualDigest];
    if (
        digests.some((digest) => digest !== undefined && !/^sha256:[a-f0-9]{64}$/u.test(digest)) ||
        (diagnostic.code === "build_mismatch" &&
            (digests.some((digest) => digest === undefined) ||
                diagnostic.expectedDigest === diagnostic.actualDigest)) ||
        (diagnostic.code !== "build_mismatch" && !diagnostic.issues?.length)
    ) {
        return undefined;
    }
    if (
        diagnostic.issues?.some(
            (issue) =>
                !/^[a-z][a-z0-9_.-]*$/u.test(issue.code) ||
                /[\x00-\x1f\x7f]/u.test(issue.message) ||
                (issue.path !== undefined &&
                    !/^[a-zA-Z0-9_-][a-zA-Z0-9._-]*(?:\/[a-zA-Z0-9_-][a-zA-Z0-9._-]*)*$/u.test(issue.path)),
        )
    ) {
        return undefined;
    }
    return diagnostic;
}

/** Expected build failures carry only bounded, deliberately public diagnostics. */
export class CollectionPublicationBuildError extends RepositoryRequestError {
    readonly publicationDiagnostic: PublicationDiagnostic;
    constructor(diagnostic: PublicationDiagnostic, cause?: unknown, response?: RepositoryRefusalResponse) {
        const parsed = readPublicationDiagnostic(diagnostic);
        if (!parsed) {
            throw new TypeError("Invalid publication diagnostic");
        }
        const first = parsed.issues?.[0];
        let detail = first
            ? [first.path, first.code, first.message].filter(Boolean).join(": ").slice(0, 256).toWellFormed()
            : "";
        while (new TextEncoder().encode(detail).byteLength > 256) {
            detail = detail.slice(0, -1).toWellFormed();
        }
        const message = `${MESSAGES[parsed.code]}${detail ? ` ${detail}` : ""}`;
        super("REJECTED", message, undefined, undefined, response, { cause });
        this.name = "CollectionPublicationBuildError";
        this.publicationDiagnostic = structuredClone(parsed);
    }
}
