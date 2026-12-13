import { FormsError } from "@bernouy/forms";
import type { FormsServices } from "@bernouy/forms";

/** Explicit predecessor adapter; native identity uses the Source claims adapter. */
export function predecessorFormsPrincipal(instanceId: string): FormsServices["principal"] {
    return (context: Parameters<FormsServices["principal"]>[0]) => {
        if (!context.connectionId) {
            throw new FormsError("CORE_UNAVAILABLE");
        }
        if (
            (!context.actorKind || context.actorKind === "anonymous") &&
            !context.subjectId &&
            !context.sourceInstallationId &&
            !context.systemServiceId
        ) {
            return JSON.stringify([instanceId, context.connectionId, "anonymous"]);
        }
        if (
            context.subjectId &&
            !context.sourceInstallationId &&
            !context.systemServiceId &&
            [undefined, "user", "administrator"].includes(context.actorKind)
        ) {
            return JSON.stringify([instanceId, context.connectionId, "subject", context.subjectId]);
        }
        if (context.sourceInstallationId && !context.systemServiceId) {
            return JSON.stringify([
                instanceId,
                context.connectionId,
                "delegation",
                context.sourceInstallationId,
                context.subjectId ?? context.actorKind ?? "anonymous",
            ]);
        }
        throw new FormsError("SUBMISSION_NOT_ALLOWED");
    };
}
