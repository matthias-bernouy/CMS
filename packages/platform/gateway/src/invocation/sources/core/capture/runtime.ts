import type { SourceGatewayOptions } from "../interfaces/ports";
import { assertSourceScope } from "@bernouy/ulvia-sources/runtime";

/** Host ports are captured once; later configuration mutation cannot replace authority callbacks. */
export function sourceGatewayOptions(value: SourceGatewayOptions): SourceGatewayOptions {
    assertSourceScope(value.scope, value.scope);
    if (
        typeof value.routes?.resolve !== "function" ||
        typeof value.routes.isCurrent !== "function" ||
        typeof value.transport?.sendForGateway !== "function" ||
        typeof value.authorize !== "function" ||
        (value.identities && typeof value.identities.getOrCreate !== "function") ||
        (value.commandAudit && typeof value.commandAudit.append !== "function") ||
        (value.schemaVersions && typeof value.schemaVersions.seal !== "function") ||
        (value.delegations &&
            [value.delegations.issue, value.delegations.authorize, value.delegations.close].some(
                (port) => typeof port !== "function",
            )) ||
        [value.now, value.requestId, value.commandSettled].some(
            (port) => port !== undefined && typeof port !== "function",
        )
    ) {
        throw new TypeError("Source gateway requires native routing, fenced dispatch and current host grants");
    }
    return Object.freeze({
        ...value,
        scope: Object.freeze({ instanceId: value.scope.instanceId, siteId: value.scope.siteId }),
        routes: Object.freeze({
            resolve: value.routes.resolve.bind(value.routes),
            isCurrent: value.routes.isCurrent.bind(value.routes),
        }),
        transport: Object.freeze({ sendForGateway: value.transport.sendForGateway.bind(value.transport) }),
        ...(value.identities
            ? { identities: Object.freeze({ getOrCreate: value.identities.getOrCreate.bind(value.identities) }) }
            : {}),
        ...(value.commandAudit
            ? { commandAudit: Object.freeze({ append: value.commandAudit.append.bind(value.commandAudit) }) }
            : {}),
        ...(value.schemaVersions
            ? { schemaVersions: Object.freeze({ seal: value.schemaVersions.seal.bind(value.schemaVersions) }) }
            : {}),
        ...(value.delegations
            ? {
                  delegations: Object.freeze({
                      issue: value.delegations.issue.bind(value.delegations),
                      authorize: value.delegations.authorize.bind(value.delegations),
                      close: value.delegations.close.bind(value.delegations),
                  }),
              }
            : {}),
    });
}
