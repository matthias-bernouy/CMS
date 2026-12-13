import {
    compileProviderRoutes,
    createProviderContractRelay,
    DefaultProviderCapabilityDispatcher,
} from "@bernouy/cms-gateway/provider/server";
import type { ProviderCapabilityInvocationContext } from "@bernouy/cms-gateway/provider/server";
import type { ProviderRoute } from "@bernouy/cms-gateway/provider/server";
import type { SourceSchemaSeal } from "@bernouy/cms-gateway/provider/server";
import type { ProviderInvocationClaims } from "@bernouy/cms-gateway/protocol";
import type { CompiledImplementations } from "ulvia-sdk/interfaces/providers";
import type { ProviderRuntimeOptions, StoredOperationAuthorization } from "ulvia-sdk/interfaces/runtime";
import { registerCapabilityPlans } from "ulvia-sdk/provider/register";
import { providerPlan } from "ulvia-sdk/compiler/plan";
import type { RuntimeCapabilityPlan } from "ulvia-sdk/compiler/plan";
import { NOOP_LOGGER } from "@bernouy/logging";

interface CapabilityReceiverBuild<Dependencies> {
    readonly plan: readonly RuntimeCapabilityPlan<Dependencies>[];
    readonly routes: readonly ProviderRoute[];
}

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
    return createCapabilityImplementationHandler(
        {
            plan: providerPlan(build),
            routes: compileProviderRoutes(build.implementedContracts),
        },
        providerId,
        dependencies,
        options,
        assertDispatch,
        sealSourceSchema,
        authorizeStoredOperation,
    );
}

/** Shared execution engine; native Sources supply their actual capability plans and exact routes. */
export function createCapabilityImplementationHandler<Dependencies>(
    build: CapabilityReceiverBuild<Dependencies>,
    providerId: string,
    dependencies: Dependencies,
    options: ProviderRuntimeOptions,
    assertDispatch?: (context: ProviderCapabilityInvocationContext) => void,
    sealSourceSchema?: SourceSchemaSeal,
    authorizeStoredOperation?: StoredOperationAuthorization,
    assertInput?: (context: ProviderCapabilityInvocationContext, input: Readonly<Record<string, unknown>>) => void,
): (request: Request) => Promise<Response> {
    const scope = Object.freeze({ ...options.scope });
    if (!scope.siteId || !scope.instanceId || typeof options.authorize !== "function") {
        throw new TypeError("Provider scope and explicit authorization policy are required");
    }
    if (
        build.plan.some(({ capability }) => capability.schemaResolver) &&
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
    registerCapabilityPlans(
        build.plan,
        build.routes,
        dispatcher,
        dependencies,
        {
            ...runtimeOptions,
            providerId: providerId,
        },
        claimsFor,
        authorizeStoredOperation,
        assertInput,
    );
    dispatcher.sealCapabilities(
        build.plan.map(({ contractId: apiId, capability }) => ({ apiId, capabilityId: capability.id })),
    );
    return async (request) => {
        const verified = await (async () => {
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
        })();
        if (!verified) {
            return new Response(null, { status: 401, headers: { "cache-control": "no-store" } });
        }
        const relay = createProviderContractRelay(
            build.routes,
            dispatcher,
            verified,
            logger ?? NOOP_LOGGER,
            (claims) => authorize(claims, request),
            undefined,
            runtimeOptions.schemaVersions,
            sealSourceSchema,
        );
        return (await relay(request, verified.claims)) ?? new Response(null, { status: 404 });
    };
}
