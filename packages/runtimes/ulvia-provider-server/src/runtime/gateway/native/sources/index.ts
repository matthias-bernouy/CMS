import { NativeAcceptedInvocations } from "./authority/accepted";
import { assertSourceScope } from "@bernouy/ulvia-sources/runtime";
import { CatalogueSourceRouteResolver, SourceCapabilityGateway } from "@bernouy/cms-gateway/source";
import { nativeSourceTransport } from "./host/transport";
import { createSourceHttpHandler } from "@bernouy/cms-gateway/source/http";
import { nativeSourceNetwork } from "./host/network";
import { SourceCredentialAuthenticator } from "@bernouy/cms-gateway/source/credentials";
import { MongoSourceCommandAuditStore } from "@bernouy/cms-gateway/source/audit/mongo";
import { MongoSourceSchemaVersions } from "@bernouy/cms-gateway/source/schema/mongo";
import { SourceDelegationAuthority } from "@bernouy/cms-gateway/source/delegation";
import { MongoSourceDelegationStore } from "@bernouy/cms-gateway/source/delegation/mongo";
import type { NativeSourceGatewayOptions } from "./interfaces";
import { nativeSourceGatewayStores } from "./stores";
import { nativeSourceGatewayAccess } from "./authority/access";
import { nativeSourceLeaseBroker } from "./authority/broker";
import { NativeSourceMachineBudget } from "./authority/budget";
import { nativeSourceReceiverAuthority } from "./authority/receiver";

/** Production adapters for one native realm. Construction never provisions keys, releases or installations. */
export async function createNativeSourceGateway(value: NativeSourceGatewayOptions) {
    assertSourceScope(value.scope, value.scope);
    if (
        typeof value.active !== "function" ||
        !value.network ||
        "authorize" in value.network ||
        "nowSeconds" in value.network ||
        (value.clock !== undefined && typeof value.clock !== "function") ||
        (value.commandSettled !== undefined && typeof value.commandSettled !== "function")
    ) {
        throw new TypeError("Native Source composition requires explicit realm and network authority");
    }
    const db = value.db;
    const scope = Object.freeze({ instanceId: value.scope.instanceId, siteId: value.scope.siteId });
    const clock = value.clock ?? (() => new Date().toISOString());
    const nowSeconds = () => Math.floor(Date.parse(clock()) / 1000);
    const active = value.active.bind(value);
    const credentials = Object.freeze({
        read: value.credentials.read.bind(value.credentials),
        state: value.credentials.state.bind(value.credentials),
        findByKeyId: value.credentials.findByKeyId.bind(value.credentials),
        activeStateByKeyId: value.credentials.activeStateByKeyId.bind(value.credentials),
    });
    const listener = value.listener && Object.freeze({ ...value.listener });
    const networkOptions = Object.freeze({ ...value.network });
    const commandSettled = value.commandSettled;
    const stores = await nativeSourceGatewayStores(db, scope, clock);
    const routes = new CatalogueSourceRouteResolver({ ...stores, scope, now: clock });
    const authentication = new SourceCredentialAuthenticator({
        credentials,
        installations: stores.installations,
        nowSeconds,
        active: async (reference) =>
            reference.instanceId === scope.instanceId && reference.siteId === scope.siteId && (await active()) === true,
    });
    let invoker: SourceCapabilityGateway;
    const access = nativeSourceGatewayAccess({
        scope,
        credentials,
        active,
        invoker: () => invoker,
        origin: (id) => routes.resolve(scope, id),
    });
    const audit = new MongoSourceCommandAuditStore(db, scope);
    const delegationStore = new MongoSourceDelegationStore(db, scope);
    const budget = new NativeSourceMachineBudget(db, scope, () => Date.parse(clock()));
    await audit.init();
    await delegationStore.init();
    await budget.init();
    const delegations = new SourceDelegationAuthority({
        scope,
        routes,
        store: delegationStore,
        ...access,
        now: () => Date.parse(clock()),
    });
    const network = nativeSourceNetwork(
        {
            ...networkOptions,
            nowSeconds,
            authorize: nativeSourceLeaseBroker({ scope, credentials, authentication, budget }),
        },
        listener,
    );
    const acceptedInvocations = new NativeAcceptedInvocations(() => Date.parse(clock()));
    invoker = new SourceCapabilityGateway({
        scope,
        routes,
        identities: stores.identities,
        authorize: access.authorize,
        delegations,
        transport: acceptedInvocations.wrap(nativeSourceTransport({ network, nowSeconds })),
        commandAudit: audit,
        schemaVersions: new MongoSourceSchemaVersions(db, scope),
        now: clock,
        ...(commandSettled ? { commandSettled } : {}),
    });
    const fetch = createSourceHttpHandler({
        scope,
        routes,
        invoker,
        authenticate: async (request) => {
            const bearer = request.headers.get("authorization");
            const current = bearer?.startsWith("Bearer ")
                ? await authentication.authenticateReturn(bearer.slice(7))
                : null;
            return current ? { actor: current.actor } : null;
        },
    });
    return Object.freeze({
        ...stores,
        scope,
        routes,
        invoker,
        authentication,
        fetch,
        inspectActor: access.inspectActor,
        credentialFingerprint: access.credentialFingerprint,
        delegations,
        acceptedInvocations,
        receiverAuthority: nativeSourceReceiverAuthority({
            scope,
            active,
            clock,
            identities: stores.identities,
            invoker,
            delegations,
        }),
    });
}
