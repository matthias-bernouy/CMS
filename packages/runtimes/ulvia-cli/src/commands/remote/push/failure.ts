import { RepositoryRequestError } from "@bernouy/repository/repository/publication";
import type { RemoteCoordinate } from "@bernouy/repository/repository/publication";
import { formatCoordinate } from "../arguments";

export class PublicationPushError extends Error {
    constructor(coordinate: RemoteCoordinate, url: string, completed: number, total: number, cause: unknown) {
        const lines = [
            `Push stopped at ${formatCoordinate(coordinate)} (${completed}/${total} completed).`,
            `Repository: ${new URL(url).origin}`,
            cause instanceof Error ? cause.message : "Publication failed.",
        ];
        if (cause instanceof RepositoryRequestError && cause.response?.status === 409 && !cause.publicationCode) {
            lines.push("Check the receiving Repository logs for the refusal reason.");
        }
        lines.push(
            "Completed releases remain published. After resolving the failure, retry the same command; exact retries are idempotent.",
        );
        super(lines.join("\n"), { cause });
        this.name = "PublicationPushError";
    }
}
