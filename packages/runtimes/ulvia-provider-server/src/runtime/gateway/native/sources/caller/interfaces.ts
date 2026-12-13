import type {
    SourceGatewayInvocation,
    SourceCapabilityGateway,
    SourceGatewayRouteResolver,
} from "@bernouy/cms-gateway/source";
import type { SourceCredentialStore } from "@bernouy/cms-gateway/source/credentials";
import type { SourceInvocationClaims } from "@bernouy/cms-gateway/source/protocol";
import type { SourceScope } from "@bernouy/ulvia-sources/runtime";

export interface ScopedSourceCallerOptions {
    readonly scope: SourceScope;
    readonly sourceId: string;
    readonly routes: SourceGatewayRouteResolver;
    readonly invoker: Pick<SourceCapabilityGateway, "invoke" | "assertAuthorized">;
    readonly credentials: Pick<SourceCredentialStore, "state">;
    readonly now?: () => number;
}
export type ScopedSourceCallOptions = Pick<
    SourceGatewayInvocation,
    | "bindingId"
    | "bindingTransport"
    | "binaryBody"
    | "idempotencyKey"
    | "requestContext"
    | "metadataOnly"
    | "signal"
    | "expectedTarget"
> & { readonly authority: "source" | "delegated" };
/** Host-verified SDK context only. This port cannot authenticate request-supplied JSON. */
export interface ScopedSourceCallContext {
    readonly sourceInvocation?: SourceInvocationClaims;
}
