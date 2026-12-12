import { createSchemaVersionAuthority } from "./native/schemaVersions";
import { MongoSchemaVersions } from "@bernouy/cms-gateway/provider/schema-mongo";
import { createCommandPreparer } from "./providers/authority/prepareCommand";
import type { NodeGatewayHttpNetworkFactory } from "@bernouy/cms-gateway/http/node";
import { createMachinePreparer } from "./providers/authority/prepareMachine";
import { createDispatchPreparer } from "./providers/authority/prepareDispatch";
import { gatewayObservability } from "@bernouy/cms-gateway/observability/node";
import { createNativeContractUpgrades } from "./native/contractUpgrades";
import { workflowUsage } from "../recovery/workflows/usage";
import { capabilityGranted } from "@bernouy/ulvia-sources/execution/selections";
import { ProviderIdentityAliases } from "@bernouy/cms-gateway/identity";
import {
    GatewayAuthorityReads,
    CapabilityGateway,
    CatalogueGatewayRouteResolver,
    GatewayDispatchRejected,
} from "@bernouy/cms-gateway";
import { MongoGatewayCommandAuditStore } from "@bernouy/cms-gateway/audit/mongo";
import { createDelegationAuthority, inspectDelegationActor } from "./providers/authority/delegations";
import { invocationAuthority } from "@bernouy/cms-gateway/http";
import { HttpGatewayTransport } from "@bernouy/cms-gateway/http";
import { NodeGatewayHttpNetwork } from "@bernouy/cms-gateway/http/node";
import { createInvocationIssuer } from "./providers/authority/issueInvocation";
import { createSecretResolver } from "@bernouy/secret-store";
import type { ProviderStores } from "../stores/providerStores";
import { RefreshingProviderRoutes } from "./providers/RefreshingProviderRoutes";
import type { ProviderReportReader } from "@bernouy/repository/providers/management";
import { createProviderGatewayAccess } from "./access";

export async function createProviderGateway(
    stores: ProviderStores,
    siteId: string,
    observations: { readReport: ProviderReportReader; reportFailure(installationId: string, error: unknown): void },
    createNetwork: NodeGatewayHttpNetworkFactory = (options) => new NodeGatewayHttpNetwork(options),
) {
    const { db, releases, manifests, installations, selections } = stores;
    const resolveSecret = createSecretResolver(stores.contractSecrets.installations);
    const catalogue = new CatalogueGatewayRouteResolver({
        selections,
        installations,
        releases,
        manifests,
        executionState: stores.executionState,
    });
    const captureAuthority = (ids: readonly string[]) =>
        GatewayAuthorityReads.capture(siteId, selections, installations, stores.executionState, ids);
    const routes = new RefreshingProviderRoutes(catalogue, { installations, resolveSecret, ...observations });
    const network = createNetwork({
        allowPrivateAddresses: true,
        authorize: async (request) => {
            try {
                return { token: (await issueInvocation(invocationAuthority(request), request.authorityReads)).token };
            } catch (error) {
                const status = error && typeof error === "object" && "status" in error ? Number(error.status) : 0;
                const denied = error && typeof error === "object" && "code" in error && error.code === "not_authorized";
                if (status === 403 || status === 429 || denied) {
                    throw new GatewayDispatchRejected(status === 429 ? "rate_limited" : "not_authorized");
                }
                throw error;
            }
        },
    });
    const access = await createProviderGatewayAccess(
        db,
        siteId,
        installations,
        manifests,
        selections,
        routes,
        resolveSecret,
    );
    const commandAudit = new MongoGatewayCommandAuditStore(db);
    await commandAudit.init();
    const identities = new ProviderIdentityAliases(stores.identities);
    let invoker: CapabilityGateway;
    const delegations = await createDelegationAuthority({
        db,
        siteId,
        routes,
        selections,
        resolveSecret,
        invoker: () => invoker,
        checkAuthority: (route, capabilityId) => catalogue.checkAuthority(route, capabilityId),
    });
    const schemaVersions = createSchemaVersionAuthority(
        siteId,
        routes,
        { assertAuthorized: (value) => invoker.assertAuthorized(value) },
        new MongoSchemaVersions(db),
    );
    invoker = new CapabilityGateway({
        schemaVersions,
        ...gatewayObservability(stores.logger),
        delegations,
        transportFencesRoute: true,
        prepareRoute: async (value) => {
            const reads = await catalogue.capture(
                value.siteId,
                value.contractId,
                value.actor.kind === "provider" ? [value.actor.installationId] : [],
            );
            return { reads, route: await routes.resolve(value.siteId, value.contractId, reads) };
        },
        routes,
        identities,
        transport: new HttpGatewayTransport({ network }),
        authorize: async (actor, capability, route, reads) => {
            const current = reads ? await reads.selection(selections, siteId) : await selections.get(siteId);
            return Boolean(
                current &&
                    capabilityGranted(current.grants, route.selection.contractId, capability.id) &&
                    (await access.authorize(actor, capability, route)),
            );
        },
        commandAudit,
    });
    const resolvePageCapability = async (contractId: string, capabilityId: string) => {
        const route = await routes.resolve(siteId, contractId);
        const capability = route?.requestedRelease.admission.release.capabilities.find(({ id }) => id === capabilityId);
        return route && capability
            ? {
                  access: capability.access,
                  version: route.requestedRelease.admission.release.version,
                  effect: capability.behavior.effect,
                  idempotency: capability.behavior.effect === "command" ? capability.behavior.idempotency : undefined,
                  outputType: capability.output.type,
              }
            : null;
    };
    const issueInvocation = createInvocationIssuer(
        siteId,
        routes,
        selections,
        access.providers,
        resolveSecret,
        delegations,
        identities,
        async (subjectId) => {
            const result = await invoker.invoke({
                siteId,
                contractId: "ulvia/cms.access",
                capabilityId: "inspect-actor",
                input: { subjectId },
                actor: { kind: "system", serviceId: "cms-gateway" },
            });
            if (result.kind !== "success" || !result.output || typeof result.output !== "object") {
                return null;
            }
            const actor = result.output as Record<string, unknown>;
            return actor.state === "authenticated" &&
                actor.subjectId === subjectId &&
                typeof actor.administrator === "boolean"
                ? actor.administrator
                    ? "administrator"
                    : "user"
                : null;
        },
        { capture: captureAuthority, check: (route, capabilityId) => catalogue.checkAuthority(route, capabilityId) },
    );

    const contractUpgrades = createNativeContractUpgrades(
        stores.selectionChanges.store,
        stores.selectionChanges.dependencies,
        stores.upgradeStorage,
        {
            usage: async () => {
                const inventory = await stores.collectionUpgrades.inventory(siteId);
                const workflows = await workflowUsage(stores.db);
                return {
                    complete: inventory.complete && workflows.complete,
                    revision: JSON.stringify([inventory.digest, workflows.revision]),
                    unknown: [...inventory.unknown, ...workflows.unknown],
                    contracts: workflows.contracts,
                    requirements: [
                        ...workflows.requirements,
                        ...inventory.references.flatMap((reference) =>
                            reference.type !== "resource" && reference.scope === "runtime" ? [reference] : [],
                        ),
                    ],
                };
            },
            served: async (selection) => {
                const stored = await installations.get({ siteId, installationId: selection.installationId });
                const report = stored?.observation?.report;
                const served = report?.implementations.find(
                    (implementation) =>
                        implementation.contractId === selection.contractId &&
                        implementation.version === selection.version &&
                        implementation.digest === selection.digest,
                );
                return {
                    available: stored?.installation.status === "enabled" && served?.status === "ready",
                    revision: JSON.stringify({
                        installation: stored?.installation,
                        instanceId: report?.instanceId,
                        manifest: report?.manifest,
                        implementations: report?.implementations,
                    }),
                };
            },
        },
    );

    const prepareInvocation = createDispatchPreparer({
        siteId,
        captureAuthority,
        routes,
        identities,
        delegations,
        issue: issueInvocation,
        inspectActor: (actor) => inspectDelegationActor(invoker, siteId, actor),
    });

    return {
        siteId,
        describeContract: (contractId: string) => catalogue.describe(siteId, contractId),
        catalogueRevision: async () => {
            if (!releases.revision || !manifests.revision || !installations.revision) {
                return null;
            }
            const [selected, installed, contracts, providers] = await Promise.all([
                selections.get(siteId),
                installations.revision(siteId),
                releases.revision(),
                manifests.revision(),
            ]);
            return JSON.stringify([siteId, selected?.revision ?? null, installed, contracts, providers]);
        },
        contractUpgrades,
        releases,
        manifests,
        installations,
        selections,
        routes,
        invoker,
        commandAudit,
        schemaVersions,
        invocations: {
            issue: issueInvocation,
            prepare: prepareInvocation,
            prepareCommand: createCommandPreparer(identities, commandAudit, prepareInvocation),
            prepareProvider: createMachinePreparer(access.providers, prepareInvocation),
        },
        delegations,
        providers: access.providers,
        resolvePageCapability,
        identities,
        isAdministrator: access.isAdministrator,
        administrators: access.administrators,
    };
}
