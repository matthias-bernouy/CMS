import { createSourceHttpHandler } from "@bernouy/cms-gateway/source/http";
import type { SourceHttpHandlerOptions } from "@bernouy/cms-gateway/source/http";
import type { SourceGatewayInvocation } from "@bernouy/cms-gateway/source";
import type { createNativeSourceGateway } from "../../gateway/native/sources";
import type { createScopedSourceCaller } from "../../gateway/native/sources/caller";
import type { ScopedSourceCallContext } from "../../gateway/native/sources/caller/interfaces";

/** Decode the selected native binding; only public nonsensitive binary queries enter the SVG cache. */
export function nativeSvgReader(
    gateway: Awaited<ReturnType<typeof createNativeSourceGateway>>,
    caller: ReturnType<typeof createScopedSourceCaller>,
    context: ScopedSourceCallContext,
) {
    const options = (value: Omit<SourceGatewayInvocation, "input">) => ({
        authority: "delegated" as const,
        bindingId: value.bindingId,
        bindingTransport: value.bindingTransport,
        signal: value.signal,
        expectedTarget: value.expectedTarget,
        ...(value.metadataOnly ? { metadataOnly: true } : {}),
    });
    return publicSourceSvgReader(gateway, {
        assertAuthorized: (value) =>
            caller.assertAuthorized(context, value.sourceId, value.capabilityId, options(value)),
        invoke: (value) => caller.invoke(context, value.sourceId, value.capabilityId, value.input, options(value)),
    });
}

/** Host-created anonymous maintenance reads and browser-delegated reads share the same public binary guard. */
export function publicSourceSvgReader(
    gateway: Awaited<ReturnType<typeof createNativeSourceGateway>>,
    invoker: SourceHttpHandlerOptions["invoker"],
) {
    return createSourceHttpHandler({
        scope: gateway.scope,
        routes: gateway.routes,
        authenticate: async () => ({ actor: { kind: "anonymous" } }),
        invoker: {
            assertAuthorized: async (value) => {
                const api = await gateway.routes.describe(gateway.scope, value.sourceId);
                const capability = api?.capabilities.find(
                    ({ definition }) => definition.id === value.capabilityId,
                )?.definition;
                if (
                    !capability ||
                    capability.access !== "public" ||
                    capability.behavior.effect !== "query" ||
                    capability.behavior.sensitive ||
                    capability.output.type !== "binary"
                ) {
                    throw new Error("Inline SVG requires a public nonsensitive binary Source query");
                }
                await invoker.assertAuthorized(value);
            },
            invoke: invoker.invoke.bind(invoker),
        },
    });
}
