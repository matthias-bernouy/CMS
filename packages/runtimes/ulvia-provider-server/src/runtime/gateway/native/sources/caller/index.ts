import { parseSourceInvocationClaims } from "@bernouy/cms-gateway/source/protocol";
import { assertSourceScope } from "@bernouy/ulvia-sources/runtime";
import { canonicalizeIJson, parseStrictJson, deepFreeze } from "@bernouy/ulvia-sources/language/protocol";
import type { ScopedSourceCallerOptions, ScopedSourceCallOptions, ScopedSourceCallContext } from "./interfaces";

/** Co-located Sources still invoke the generic Gateway. The runtime binds identity; callers choose intent explicitly. */
export function createScopedSourceCaller(value: ScopedSourceCallerOptions) {
    const scope = Object.freeze({ instanceId: value.scope.instanceId, siteId: value.scope.siteId });
    const sourceId = value.sourceId;
    const resolve = value.routes.resolve.bind(value.routes);
    const invoke = value.invoker.invoke.bind(value.invoker);
    const state = value.credentials.state.bind(value.credentials);
    const now = value.now?.bind(value) ?? Date.now;
    const authorize = value.invoker.assertAuthorized.bind(value.invoker);
    const prepare = async (context: ScopedSourceCallContext, value: ScopedSourceCallOptions) => {
        const claims = parseSourceInvocationClaims(context.sourceInvocation);
        assertSourceScope(scope, claims);
        if (claims.source.sourceId !== sourceId) {
            throw new Error("Source caller context crossed its code-owned identity");
        }
        if (
            !value ||
            Object.values(Object.getOwnPropertyDescriptors(value)).some((field) => !Object.hasOwn(field, "value")) ||
            Object.keys(value).some(
                (key) =>
                    ![
                        "authority",
                        "bindingId",
                        "bindingTransport",
                        "binaryBody",
                        "idempotencyKey",
                        "requestContext",
                        "metadataOnly",
                        "signal",
                        "expectedTarget",
                    ].includes(key),
            )
        ) {
            throw new TypeError("Invalid Source caller options");
        }
        const { binaryBody, signal, ...data } = value;
        if (
            binaryBody &&
            Object.values(Object.getOwnPropertyDescriptors(binaryBody)).some((field) => !("value" in field))
        ) {
            throw new TypeError("Accessor Source body metadata is forbidden");
        }
        const options = Object.freeze({
            ...(deepFreeze(
                parseStrictJson(
                    canonicalizeIJson(
                        Object.fromEntries(Object.entries(data).filter(([, field]) => field !== undefined)),
                        16,
                    ),
                    64 * 1024,
                    16,
                ),
            ) as Omit<ScopedSourceCallOptions, "binaryBody" | "signal">),
            ...(binaryBody ? { binaryBody: Object.freeze({ ...binaryBody }) } : {}),
            ...(signal ? { signal } : {}),
        });
        if (options.authority !== "source" && options.authority !== "delegated") {
            throw new TypeError("Source calls require explicit source or delegated authority");
        }
        const delegation = options.authority === "delegated" ? claims.delegation : undefined;
        if (options.authority === "delegated" && (!delegation || delegation.expiresAt <= now())) {
            throw new Error("Source delegation is missing or expired");
        }
        const origin = await resolve(scope, sourceId);
        const installed = origin?.installation.installation;
        if (
            !installed ||
            !installed.gatewayCredentialRef ||
            installed.id !== claims.installationId ||
            origin?.installation.authorityDigest !== claims.authorityDigest ||
            canonicalizeIJson(installed.approval.source) !== canonicalizeIJson(claims.source)
        ) {
            throw new Error("Source caller installation authority changed");
        }
        const identity = {
            ...scope,
            sourceId,
            installationId: installed.id,
            direction: "return" as const,
            credentialRef: installed.gatewayCredentialRef,
        };
        const credential = await state(identity);
        if (
            !credential ||
            credential.status !== "active" ||
            canonicalizeIJson(credential.identity) !== canonicalizeIJson(identity) ||
            (delegation && delegation.expiresAt <= now())
        ) {
            throw new Error("Source caller return authority is unavailable");
        }
        const { authority: _authority, ...request } = options;
        return {
            ...request,
            ...scope,
            actor: {
                kind: "source" as const,
                source: claims.source,
                installationId: installed.id,
                credentialFingerprint: credential.fingerprint,
            },
            ...(delegation ? { delegationTicket: delegation.ticket } : {}),
            ...(claims.trace ? { trace: claims.trace } : {}),
            ...(claims.eventCausation ? { eventCausation: claims.eventCausation } : {}),
        };
    };
    return Object.freeze({
        async invoke(
            context: ScopedSourceCallContext,
            targetSourceId: string,
            capabilityId: string,
            input: unknown,
            value: ScopedSourceCallOptions,
        ) {
            const body = deepFreeze(parseStrictJson(canonicalizeIJson(input, 64), 64 * 1024 * 1024, 64));
            const request = await prepare(context, value);
            return invoke({ ...request, sourceId: targetSourceId, capabilityId, input: body });
        },
        async assertAuthorized(
            context: ScopedSourceCallContext,
            targetSourceId: string,
            capabilityId: string,
            options: ScopedSourceCallOptions,
        ) {
            const request = await prepare(context, options);
            return authorize({ ...request, sourceId: targetSourceId, capabilityId });
        },
    });
}
