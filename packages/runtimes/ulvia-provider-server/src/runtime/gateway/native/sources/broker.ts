import type { SourceScope } from "@bernouy/ulvia-sources/runtime";
import type { SourceCredentialStore, SourceCredentialAuthenticator } from "@bernouy/cms-gateway/source/credentials";
import type { SourceHttpExchange } from "@bernouy/cms-gateway/source/http";
import { signSourceInvocationToken } from "@bernouy/cms-gateway/source/protocol";
import { SourceGatewayError } from "@bernouy/cms-gateway/source";
import type { NativeSourceMachineBudget } from "./budget";

/** Called after DNS; final capability/actor/selection fencing is independently retained by the transport. */
export function nativeSourceLeaseBroker(options: {
    scope: SourceScope;
    credentials: Pick<SourceCredentialStore, "read">;
    authentication: SourceCredentialAuthenticator;
    budget: NativeSourceMachineBudget;
}) {
    return async (request: SourceHttpExchange) => {
        const claims = request.claims;
        if (claims.instanceId !== options.scope.instanceId || claims.siteId !== options.scope.siteId) {
            throw new SourceGatewayError("not_authorized", "Source lease escaped its host realm");
        }
        const material = await options.credentials.read({
            ...options.scope,
            sourceId: claims.source.sourceId,
            installationId: claims.installationId,
            credentialRef: request.credentialRef,
            direction: "forward",
        });
        if (!material) {
            throw new SourceGatewayError("not_authorized", "Source forward credential is unavailable");
        }
        const token = signSourceInvocationToken(material.secret, claims);
        // Verify current key, realm and installation again after asynchronous secret resolution.
        const current = await options.authentication.authenticateInvocation(token);
        if (
            !current ||
            current.installation.installation.endpoint !== request.origin ||
            current.installation.installation.credentialRef !== request.credentialRef
        ) {
            throw new SourceGatewayError("not_authorized", "Source authority changed before lease issue");
        }
        await options.budget.consume(request);
        return { token };
    };
}
