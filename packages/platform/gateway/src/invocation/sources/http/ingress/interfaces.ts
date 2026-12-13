import type { SourceScope } from "@bernouy/ulvia-sources/runtime";
import type { SourceGatewayRouteResolver } from "../../interfaces";
import type {
    SourceGatewayActor,
    SourceGatewayInvocation,
    SourceGatewayInvoker,
} from "../../core/interfaces/invocation";

export interface SourceHttpInvoker extends SourceGatewayInvoker {
    assertAuthorized(value: Omit<SourceGatewayInvocation, "input">): Promise<void>;
}
export interface SourceHttpAuthentication {
    readonly actor: SourceGatewayActor;
    readonly actorCredential?: SourceGatewayInvocation["actorCredential"];
    readonly trace?: SourceGatewayInvocation["trace"];
    readonly eventCausation?: SourceGatewayInvocation["eventCausation"];
}
export interface SourceHttpHandlerOptions {
    readonly scope: SourceScope;
    readonly routes: SourceGatewayRouteResolver;
    readonly invoker: SourceHttpInvoker;
    /** A null result refuses; anonymous authority must also be supplied explicitly by the host. */
    authenticate(request: Request): Promise<SourceHttpAuthentication | null>;
    readonly prefix?: string;
    readonly requestHeaders?: readonly string[];
    /** Total JSON body-read deadline after authorization, 15 seconds by default. */
    readonly jsonBodyTimeoutMs?: number;
}
