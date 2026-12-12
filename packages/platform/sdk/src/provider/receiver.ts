import { createProviderHandler, DefaultProviderCapabilityDispatcher } from "@bernouy/cms-gateway/provider/server";
import type { ProviderCapabilityInvocationContext } from "@bernouy/cms-gateway/provider/server";
import type { SourceSchemaSeal } from "@bernouy/cms-gateway/provider/server";
import type { ProviderInvocationClaims } from "@bernouy/cms-gateway/protocol";
import type { CompiledImplementations } from "ulvia-sdk/interfaces/providers";
import type { ProviderRuntimeOptions, StoredOperationAuthorization } from "ulvia-sdk/interfaces/runtime";
import { registerProviderHandlers } from "ulvia-sdk/provider/register";

/** Reuses the Gateway receiver; hosts supply credentials, authorization and listening. */
export function createImplementationHandler<Dependencies>(
    build: CompiledImplementations<Dependencies>,
    providerId: string,
    dependencies: Dependencies,
    options: ProviderRuntimeOptions,
    assertDispatch?: (context: ProviderCapabilityInvocationContext) => void,
    sealSourceSchema?: SourceSchemaSeal,
    authorizeStoredOperation?: StoredOperationAuthorization,
): (request: Request) => Promise<Response> {
    const scope = Object.freeze({ ...options.scope });
    if (!scope.siteId || !scope.instanceId || typeof options.authorize !== "function") {
        throw new TypeError("Provider scope and explicit authorization policy are required");
    }
    if (
        build.implementedContracts.some(({ capabilities }) =>
            capabilities.some(({ definition }) => definition.schemaResolver),
        ) &&
        !options.schemaVersions &&
        !sealSourceSchema
    ) {
        throw new TypeError("Schema resolver capabilities require a host-owned durable version store");
    }
    const verifiedRequests = new WeakMap<Request, ProviderInvocationClaims>();
    const claimsFor = (context: ProviderCapabilityInvocationContext) => {
        assertDispatch?.(context);
        const request = context.http?.transportRequest;
        const claims = request ? verifiedRequests.get(request) : undefined;
        if (!claims) {
            throw new TypeError("Invocation has no verified Provider request scope");
        }
        return claims;
    };
    const runtimeOptions = Object.freeze({ ...options, scope });
    const { authenticate, authorize, logger } = runtimeOptions;
    const dispatcher = new DefaultProviderCapabilityDispatcher();
    registerProviderHandlers(
        build,
        dispatcher,
        dependencies,
        {
            ...runtimeOptions,
            providerId: providerId,
            implementations: build.implementations,
        },
        claimsFor,
        authorizeStoredOperation,
    );
    const fetch = createProviderHandler({
        contracts: build.implementedContracts,
        dispatcher,
        ...(logger ? { logger } : {}),
        authorize,
        schemaVersions: runtimeOptions.schemaVersions,
        ...(sealSourceSchema ? { sealSourceSchema } : {}),
        authenticate: async (request) => {
            try {
                const verified = await authenticate(request);
                if (
                    !verified ||
                    verified.siteId !== scope.siteId ||
                    verified.providerId !== providerId ||
                    verified.claims.instanceId !== scope.instanceId
                ) {
                    return null;
                }
                verifiedRequests.set(request, verified.claims);
                return verified;
            } catch {
                return null;
            }
        },
    });
    return fetch;
}
