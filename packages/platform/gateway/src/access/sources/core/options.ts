import { assertSourceScope } from "@bernouy/ulvia-sources/runtime";
import type { SourceDelegationAuthorityOptions } from "../interfaces/authority";

export function sourceDelegationOptions(value: SourceDelegationAuthorityOptions): SourceDelegationAuthorityOptions {
    assertSourceScope(value.scope, value.scope);
    const store = value.store;
    if (
        typeof value.routes?.resolve !== "function" ||
        typeof value.routes.isCurrent !== "function" ||
        [
            store?.create,
            store?.get,
            store?.consume,
            store?.close,
            value.inspectActor,
            value.credentialFingerprint,
            value.authorize,
        ].some((port) => typeof port !== "function") ||
        (value.now !== undefined && typeof value.now !== "function")
    ) {
        throw new TypeError(
            "Native Source delegation needs scoped storage and fresh actor, credential and route authority",
        );
    }
    return Object.freeze({
        ...value,
        scope: Object.freeze({ instanceId: value.scope.instanceId, siteId: value.scope.siteId }),
        routes: Object.freeze({
            resolve: value.routes.resolve.bind(value.routes),
            isCurrent: value.routes.isCurrent.bind(value.routes),
        }),
        store: Object.freeze({
            create: store.create.bind(store),
            get: store.get.bind(store),
            consume: store.consume.bind(store),
            close: store.close.bind(store),
        }),
    });
}
