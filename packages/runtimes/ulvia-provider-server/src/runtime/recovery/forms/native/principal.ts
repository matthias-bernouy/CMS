import { parseSourceInvocationClaims } from "@bernouy/cms-gateway/source/protocol";
import { parseSourceReference } from "@bernouy/ulvia-sources/runtime";
import { FormsError } from "@bernouy/forms";
import type { FormsServices } from "@bernouy/forms";
import { canonicalizeIJson } from "@bernouy/ulvia-sources/language/protocol";
import type { SourceMachineCallerOptions } from "../../../gateway/native/sources/caller/interfaces";

/** Host-verified SDK context only. Browser identities retain their immutable v1 replay key; Source callers retain their Source ID. */
export function nativeFormsPrincipal(
    machine: Pick<SourceMachineCallerOptions, "scope" | "source" | "receiver">,
): FormsServices["principal"] {
    const scope = Object.freeze({ instanceId: machine.scope.instanceId, siteId: machine.scope.siteId });
    const source = parseSourceReference(machine.source);
    const receiver = Object.freeze({ ...machine.receiver });
    return (context) => {
        let claims;
        try {
            claims = parseSourceInvocationClaims(context.sourceInvocation);
        } catch {
            throw new FormsError("SUBMISSION_NOT_ALLOWED");
        }
        if (
            !claims ||
            claims.instanceId !== scope.instanceId ||
            claims.siteId !== scope.siteId ||
            claims.requested.sourceId !== "ulvia/cms.forms" ||
            claims.accountId !== receiver.accountId ||
            claims.runtimeInstanceId !== receiver.runtimeInstanceId ||
            canonicalizeIJson(claims.source) !== canonicalizeIJson(source)
        ) {
            throw new FormsError("SUBMISSION_NOT_ALLOWED");
        }
        const prefix = [scope.instanceId, claims.installationId];
        const actor = claims.actor;
        if (actor.kind === "system") {
            throw new FormsError("SUBMISSION_NOT_ALLOWED");
        }
        if (actor.kind === "source") {
            return JSON.stringify([...prefix, "source", actor.source.sourceId, actor.installationId]);
        }
        if (claims.origin) {
            return JSON.stringify([
                ...prefix,
                "delegation",
                claims.origin.source.sourceId,
                claims.origin.installationId,
                actor.kind === "anonymous" ? "anonymous" : actor.subjectId,
            ]);
        }
        return actor.kind === "anonymous"
            ? JSON.stringify([...prefix, "anonymous"])
            : JSON.stringify([...prefix, "subject", actor.subjectId]);
    };
}
