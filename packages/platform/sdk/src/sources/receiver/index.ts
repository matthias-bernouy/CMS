import { sourceBuild } from "../plan";
import { createCapabilityImplementationHandler } from "ulvia-sdk/provider/receiver";
import { compileSourceReceiverRoutes } from "@bernouy/cms-gateway/source/http";
import {
    prepareSourceInvocationVerifier,
    sourceInvocationIsCurrent,
    SourceInvocationRefused,
} from "@bernouy/cms-gateway/source/protocol";
import type { SourceInvocationTarget } from "@bernouy/cms-gateway/source/protocol";
import type { ProviderCapabilityInvocationContext } from "@bernouy/cms-gateway/provider/server";
import type { CompiledSource, SourceRuntime, SourceRuntimeOptions } from "../interfaces";
import { executionClaims } from "./claims";
import { receiverOptions } from "./options";
import { sourceAuthorization, currentSourceAuthority } from "./authorization";
import { sourceSchemaSeal } from "./schemas";
import { sourceRecoveredOperationAuthorization } from "./operations";
import { withoutSourceDelegationLease } from "@bernouy/cms-gateway/provider/server";

/** Hosts retain authentication, authorization, current approvals, durable adapters and listener ownership. */
export async function createSource<Dependencies>(
    build: CompiledSource<Dependencies>,
    dependencies: Dependencies,
    value: SourceRuntimeOptions,
): Promise<SourceRuntime> {
    const execution = sourceBuild(build);
    const options = receiverOptions(value);
    const { schemaVersions: _versions, assertAcceptedInput, ...executionOptions } = options;
    const sources = [build.source, ...build.dependencies];
    const verifier = await prepareSourceInvocationVerifier(
        build.source,
        {
            get: async (id, version) =>
                sources.find(({ release }) => release.sourceId === id && release.version === version) ?? null,
        },
        options.scope,
    );
    const now = options.nowSeconds ?? (() => Math.floor(Date.now() / 1000));
    const requests = new WeakMap<Request, SourceInvocationTarget>();
    const routes = compileSourceReceiverRoutes(execution.view);
    const assertDispatch = (context: ProviderCapabilityInvocationContext) => {
        const target = context.http?.transportRequest ? requests.get(context.http.transportRequest) : undefined;
        if (!target || !sourceInvocationIsCurrent(target.claims, now())) {
            throw new SourceInvocationRefused();
        }
        return target;
    };
    const durableFence = async (context: ProviderCapabilityInvocationContext) => {
        const target = assertDispatch(context);
        try {
            if (await currentSourceAuthority(target, options)) {
                return;
            }
        } catch {
            /* A missing/corrupt authority snapshot never permits durable access. */
        }
        throw new SourceInvocationRefused();
    };
    const fetch = createCapabilityImplementationHandler(
        { plan: execution.plan, routes },
        options.scope.authorityId,
        dependencies,
        {
            ...executionOptions,
            scope: { instanceId: options.scope.instanceId, siteId: options.scope.siteId },
            ...(options.executeKeyed
                ? {
                      executeKeyed: async (invocation, execute) => {
                          await durableFence(invocation.context);
                          return options.executeKeyed!(invocation, execute);
                      },
                  }
                : {}),
            ...(options.operations
                ? {
                      operations: {
                          register: options.operations.register,
                          enqueue: async (invocation) => {
                              await durableFence(invocation.context);
                              return options.operations!.enqueue({
                                  ...invocation,
                                  context: withoutSourceDelegationLease(invocation.context),
                              });
                          },
                      },
                  }
                : {}),
            authenticate: async (request) => {
                const authenticated = await options.authenticate(request);
                if (!authenticated) {
                    return null;
                }
                const claims = verifier.checkClaims(authenticated, now());
                const path = new URL(request.url).pathname;
                if (
                    !routes.some(
                        (route) =>
                            route.contractId === claims.requested.sourceId &&
                            route.contractVersion === claims.requested.version &&
                            route.capability.id === claims.capabilityId &&
                            route.capability.binding.id === claims.binding.id &&
                            route.match(request.method, path),
                    )
                ) {
                    return null;
                }
                const current = await options.installations.get({
                    instanceId: claims.instanceId,
                    siteId: claims.siteId,
                    sourceId: claims.source.sourceId,
                    installationId: claims.installationId,
                });
                if (!current) {
                    return null;
                }
                const target = verifier.check(claims, current, now());
                requests.set(request, target);
                return {
                    siteId: claims.siteId,
                    providerId: options.scope.authorityId,
                    claims: executionClaims(
                        claims,
                        target.capability.output.type === "binary" && target.capability.output.resource === true,
                    ),
                    sourceInvocation: claims,
                };
            },
            authorize: sourceAuthorization(verifier, requests, options),
        },
        assertDispatch,
        sourceSchemaSeal(verifier, requests, options),
        sourceRecoveredOperationAuthorization(verifier, options),
        assertAcceptedInput
            ? (context, input) => assertAcceptedInput(assertDispatch(context).claims, input)
            : undefined,
    );
    return Object.freeze({ source: build.source, fetch });
}
