import { signSourceInvocationToken } from "@bernouy/cms-gateway/source/protocol";
import type { SourceInvocationActor } from "@bernouy/cms-gateway/source/protocol";
import type { GatewayHttpExchange } from "@bernouy/cms-gateway/http";
import type { sourceRuntimeFixture } from "./fixture";

/** Test-only broker: legacy Gateway routing remains under conversion; the actual Source wire is native. */
export function sourceAuthorization(
    fixture: Awaited<ReturnType<typeof sourceRuntimeFixture>>,
    secret: string,
    actor: SourceInvocationActor,
) {
    return async (request: GatewayHttpExchange) => {
        const authority = request.authentication;
        if (authority.kind !== "capability") {
            throw new Error("Native Source test broker requires capability authority");
        }
        if (authority.actorKind && authority.actorKind !== actor.kind) {
            throw new Error("Test broker actor does not match the scenario");
        }
        return {
            token: signSourceInvocationToken(
                secret,
                fixture.claims(authority.capabilityId, {
                    requestId: request.requestId,
                    requested: fixture.reference(authority.contractId),
                    actor,
                    ...(request.installationId ? { connectionId: request.installationId } : {}),
                    ...(authority.trace ? { trace: authority.trace } : {}),
                }),
            ),
        };
    };
}
