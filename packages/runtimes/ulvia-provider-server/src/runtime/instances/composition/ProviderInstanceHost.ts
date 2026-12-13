import { composeNativeForms } from "../../recovery/forms/native/composition";
import { localSourceMachine } from "../../gateway/native/sources/caller/local";
import { nativeAccessGovernance } from "../../gateway/native/sources/authority/governance";
import { composeNativeWorkflows } from "../../recovery/workflows/native/composition";
import type { WorkflowServices } from "@bernouy/workflows";
import { nativeSourceAdministration } from "../../gateway/native/sources/catalogue/administration";
import { composeNativeEvents } from "../../recovery/events/native/composition";
import { composeNativeAccountEvents } from "../../recovery/accounts/native";
import { createNativeContentDelivery } from "../../content/native/delivery";
import { configureNativeMaintenancePages } from "../../content/native/maintenance";
import { nativeContentRepository } from "../../content/native/repository";
import { nativeSourceCapabilities } from "../../gateway/native/sources/catalogue";
import { composeNativeAccountTemplates } from "../../authentication/templates/native/compose";
import { parseSourceReference } from "@bernouy/ulvia-sources/runtime";
import type { NativeSourceGatewayOptions } from "../../gateway/native/sources/interfaces";
import type { SourceInstanceState } from "../../authentication/sources/registry";
import {
    createOfficialSource,
    prepareOfficialSourceServices,
    createSourceOperationAdapter,
} from "@bernouy/ulvia-provider/sources";
import type { SourceHostLease } from "@bernouy/ulvia-provider/sources";
import type { SourceInstallationReference } from "@bernouy/ulvia-sources/runtime";
import { parseSourceInstallationReference } from "@bernouy/ulvia-sources/runtime";
import type { SourceCredentialStore } from "@bernouy/cms-gateway/source/credentials";
import { MongoSourceSchemaVersions } from "@bernouy/cms-gateway/source/schema/mongo";
import type { UlviaProviderDependencies } from "@bernouy/ulvia-provider";
import { createNativeSourceGateway } from "../../gateway/native/sources";
import { NativeInstanceSourceHost } from "../../gateway/native/sources/host";
import { maintenancePaused } from "../../recovery/maintenance";
import { composeAccountEvents } from "../../recovery/accounts/composition";
import { MongoSchemaVersions } from "@bernouy/cms-gateway/provider/schema-mongo";
import { composeEvents } from "../../recovery/events/composition";
import { composeWorkflows } from "../../recovery/workflows/composition";
import { workflowAuthority } from "../../recovery/workflows/authority";
import { WorkflowError } from "@bernouy/workflows";
import { composeAccountTemplates } from "../../authentication/templates/compose";
import { composeForms } from "../../recovery/forms/composition";
import { createCaptureServices } from "../../content/captures/services";
import type { HostedTransport } from "../system/hosting/transport/HostedTransport";
import type { MonitoringServices } from "@bernouy/monitoring/feature";
import type { HostingServices } from "@bernouy/hosting/feature";
import { registryInstallationPlan } from "../system/execution/registry";
import { reviewSystemUpgrade } from "../system/execution/upgrades";
import { importProviderManifest } from "@bernouy/repository/providers/sources";
import { loadOfficialManifest } from "../system/artifacts";
import type { SystemUpgradeInput, SystemInstallationPlan } from "@bernouy/ulvia-provider";
import { readStoredPlan } from "../system/execution/plan";
import type { InstanceTransitionRecord } from "@bernouy/ulvia-provider";
import { installedSourcePlan, systemSourceApis } from "../system/execution/sources/installed";
import {
    ProviderExecutionSupport,
    type ExecutionPlan,
    type SourceExecutionRelease,
} from "../system/execution/validation/support";
import type { SystemBootstrap } from "../system/execution/SystemBootstrap";
import { createRepositorySettings, repositoryTransport } from "./repositorySettings";
import { MemoryVectorStore } from "@bernouy/text-search";
import { HttpRepositoryDiscovery } from "@bernouy/repository/repository/search/http";
import { RepositoryDiscovery } from "@bernouy/repository/repository/search";
import { createInstanceDocumentation } from "./documentation";
import { createPredecessorInstanceDocumentation } from "./documentation/predecessor";
import { closeInstanceComposition } from "./disposal";
import type { CmsDocumentation } from "@bernouy/documentation";
import { ProviderDocumentation } from "./ProviderDocumentation";
import { ProviderPairing } from "../../gateway/providers/connections/ProviderPairing";
import { createPublicDelivery } from "../../content/delivery/publicDelivery";
import { ProviderConnections } from "@bernouy/cms-gateway/provider/node";
import { readRemoteProviderReport } from "../../gateway/providers/readReport";
import { providerAdministration } from "../../gateway/providers/administration";
import { compatibleTransitionRetention } from "../../stores/collections/compatibleRetention";
import { createProviderRetention } from "../../stores/collections/retention";
import { instanceMongoUrl } from "../../stores/storageRoots";
import { createNativeInvocationAuthorizer } from "../../gateway/native/authorizeInvocation";
import { join } from "node:path";
import { mkdir } from "node:fs/promises";
import { HttpCollectionRepository } from "@bernouy/repository/collections/http";
import { HttpProviderRepository } from "@bernouy/repository/providers/http";
import { ProviderManagement } from "@bernouy/repository/providers/management";
import type { ProviderManifest } from "@bernouy/ulvia-sources/execution";
import { providerReport, sourceReport } from "./reports";
import {
    CollectionSources,
    DefaultProviderCapabilityDispatcher,
    ProviderOperationExecutor,
    registerOfficialProviderCapabilities,
    type OfficialInstanceProvisioningTarget,
    type ProviderInstanceRecord,
    type ProviderInstanceRegistry,
    type ProviderInstanceTransitionExecution,
    type UlviaProviderInstanceRuntime,
} from "@bernouy/ulvia-provider";
import type { ProviderRuntimeEnv } from "../../../runtimeEnv";
import type { EncryptedInstanceCredentials } from "../../authentication/EncryptedInstanceCredentials";
import { createProviderGateway } from "../../gateway/createProviderGateway";
import { createProtectedProviderManagement } from "../../gateway/protectedManagement";
import { MongoProviderOperationStore } from "../../provider-operations/MongoProviderOperationStore";
import { RecoverySupervisor } from "../../recovery/RecoverySupervisor";
import { createProviderStores, type ProviderStores } from "../../stores/providerStores";
import { CmsFileWorkspace } from "../../stores/CmsFileWorkspace";
import { createInstanceProvisioningTarget } from "../instanceProvisioning";
import type { OfficialBootstrapSources } from "../system/bootstrap";
import { InstanceResourcePool, type ResourceLease, type ResourceLifetime } from "../InstanceResourcePool";
import { CollectionVerificationPool } from "../verification/CollectionVerificationPool";
import { CollectionSourceCaches } from "@bernouy/ulvia-provider";
import type { Logger } from "@bernouy/logging";
import { createCorrelatedRepositoryFetch } from "../../gateway/repositoryFetch";
import { createInstanceDiagnostics, connectInstanceDiagnostics } from "./diagnostics";
import { createInstanceAuth } from "../../authentication/createInstanceAuth";
import { createInstanceRepository } from "../../stores/repository/registry";

import { createRepositoryAuthoring } from "../../stores/repository/composition";

const SITE_ID = "default";
const MAX_OPEN_INSTANCES = 32;
// Keep recently active instances warm while the bounded LRU ceiling protects
// the process from an unbounded number of Mongo-backed compositions.
const INSTANCE_IDLE_MS = 15 * 60_000;

export type InstanceComposition = Readonly<{
    stores: ProviderStores;
    sources: NativeInstanceSourceHost;
    sourceGateway: Awaited<ReturnType<typeof createNativeSourceGateway>>;
    gateway: Awaited<ReturnType<typeof createProviderGateway>>;
    runtime: UlviaProviderInstanceRuntime;
    management: ProviderManagement;
    managementForPlan(plan: ExecutionPlan, execution?: ProviderInstanceTransitionExecution): ProviderManagement;
    administrators: Awaited<ReturnType<typeof createProviderGateway>>["administrators"];
    operations: ProviderOperationExecutor;
    documentation: CmsDocumentation;
    initializeAccountTemplates(checkpoint: () => void): Promise<void>;
    ensureProviderReady(): Promise<void>;
    pairOfficialProvider(): Promise<void>;
    close(): Promise<void>;
}>;

export class ProviderInstanceHost {
    hosting?: HostingServices["hosting"];
    monitoring?: MonitoringServices["monitoring"];
    transport?: HostedTransport;
    readonly #verification = new CollectionVerificationPool();
    readonly #collectionCaches = new CollectionSourceCaches();
    readonly #documentation: ProviderDocumentation;
    #closing = false;
    readonly #instances: InstanceResourcePool<InstanceComposition>;
    repositoryCreation?: {
        create(
            instance: ProviderInstanceRecord,
            expectedRevision: number,
            administratorId: string,
        ): Promise<ProviderInstanceRecord>;
        read(instance: ProviderInstanceRecord): Promise<InstanceTransitionRecord | null>;
    };

    constructor(
        private readonly env: ProviderRuntimeEnv,
        private readonly credentials: EncryptedInstanceCredentials,
        private readonly system: SystemBootstrap,
        private readonly logger: Logger,
        private readonly support: ProviderExecutionSupport,
        private readonly instances: Pick<ProviderInstanceRegistry, "get" | "update">,
        private readonly bootstrap: OfficialBootstrapSources,
        private readonly native: {
            network: NativeSourceGatewayOptions["network"];
            readInstance: (id: string) => Promise<SourceInstanceState | null>;
            credentials: Pick<SourceCredentialStore, "read" | "state" | "findByKeyId" | "activeStateByKeyId">;
            build: { version: string; digest: string };
        },
    ) {
        this.#documentation = new ProviderDocumentation(
            {
                cacheDirectory: env.ULVIA_EMBEDDING_MODEL_DIR ?? join(env.CMS_FILES_DIR, ".documentation-models"),
                localFilesOnly: Boolean(env.ULVIA_EMBEDDING_MODEL_DIR),
            },
            async (instance) => {
                const current = await instances.get(instance.id);
                if (!current || (current.status !== "ready" && current.status !== "provisioning")) {
                    throw new Error("Documentation instance is not available for preparation");
                }
                return this.open(current);
            },
            logger,
        );
        this.#instances = new InstanceResourcePool(
            (key, lifetime) => this.createComposition(this.#records.get(key)!, lifetime),
            (composition) => composition.close(),
            { maxEntries: MAX_OPEN_INSTANCES, idleMs: INSTANCE_IDLE_MS },
        );
    }

    readonly #records = new Map<string, ProviderInstanceRecord>();
    readonly #registryVectors = new MemoryVectorStore(8192);

    async isCurrentAdministrator(instanceId: string, providerSubjectId: string): Promise<boolean> {
        const instance = await this.instances.get(instanceId);
        if (!instance || instance.status !== "ready") {
            return false;
        }
        const lease = await this.open(instance);
        try {
            const sub = await lease.resource.gateway.identities.resolve(
                { providerId: lease.resource.runtime.report.providerId },
                providerSubjectId,
            );
            return Boolean(sub && (await lease.resource.administrators.get(sub)).enabled);
        } finally {
            lease.release();
        }
    }

    async sourceRuntime(
        instance: ProviderInstanceRecord,
        value: SourceInstallationReference,
    ): Promise<SourceHostLease | null> {
        const reference = parseSourceInstallationReference(value);
        if (reference.instanceId !== instance.id || reference.siteId !== SITE_ID || instance.status !== "ready") {
            return null;
        }
        const lease = await this.open(instance);
        try {
            return await lease.resource.sources.open(reference);
        } finally {
            lease.release();
        }
    }

    async sourceGateway(instance: ProviderInstanceRecord) {
        const lease = await this.open(instance);
        try {
            if (!(await lease.resource.sources.prepare())) {
                throw new Error("Native Source state is unavailable");
            }
            return { resource: lease.resource.sourceGateway, release: lease.release };
        } catch (error) {
            lease.release();
            throw error;
        }
    }

    async runtime(instance: ProviderInstanceRecord): Promise<ResourceLease<UlviaProviderInstanceRuntime>> {
        const startedAt = performance.now();
        const lease = await this.open(instance);
        const openMs = performance.now() - startedAt;
        const readyStartedAt = performance.now();
        try {
            await lease.resource.ensureProviderReady();
        } catch (error) {
            lease.release();
            throw error;
        }
        const readyMs = performance.now() - readyStartedAt;
        this.reportRuntimeTiming(instance.id, openMs, readyMs);
        return {
            resource: {
                ...lease.resource.runtime,
            },
            release: lease.release,
        };
    }

    async target(
        instance: ProviderInstanceRecord,
        transition?: InstanceTransitionRecord,
        execution?: ProviderInstanceTransitionExecution,
    ): Promise<OfficialInstanceProvisioningTarget> {
        if (transition?.kind === "upgrade" && !transition.completedSteps.includes("manifest")) {
            if (!transition.sourcePlan || !transition.sourceRevision || !execution) {
                throw new Error("System upgrade staging requires its exact journal and lease");
            }
            execution.throwIfLeaseLost();
            const source = {
                ...instance,
                status: "ready" as const,
                revision: transition.sourceRevision,
                systemPlan: transition.sourcePlan,
            };
            await this.admitSystemUpgrade(source, transition.targetPlan, execution);
        }
        const lease = await this.open(instance);
        return {
            ...createInstanceProvisioningTarget({
                instance,
                installAccountTemplates:
                    transition?.kind !== "registry" &&
                    !transition?.sourcePlan?.contracts.some(
                        ({ contractId }) => contractId === "ulvia/cms.email-templates",
                    ),
                composition: lease.resource,
                env: this.env,
                credentials: this.credentials,
                providerSource: this.bootstrap.providers,
            }),
            release: lease.release,
        };
    }

    async registryPlan(instance: ProviderInstanceRecord) {
        const lease = await this.open(instance);
        try {
            return await registryInstallationPlan(
                instance,
                lease.resource.stores,
                this.support,
                this.env.ULVIA_PROVIDER_PUBLIC_URL,
            );
        } finally {
            lease.release();
        }
    }

    async reviewSystemUpgrade(instance: ProviderInstanceRecord, input: SystemUpgradeInput) {
        const lease = await this.open(instance);
        try {
            if (!(await lease.resource.administrators.get(input.administratorSub)).enabled) {
                throw Object.assign(new Error("System upgrade requires a current local administrator"), {
                    status: 403,
                });
            }
            return await reviewSystemUpgrade(
                instance,
                input,
                lease.resource.stores,
                this.support,
                this.system,
                this.env.ULVIA_PROVIDER_PUBLIC_URL,
            );
        } finally {
            lease.release();
        }
    }

    private async admitSystemUpgrade(
        instance: ProviderInstanceRecord,
        target: SystemInstallationPlan,
        execution: ProviderInstanceTransitionExecution,
    ) {
        const lease = await this.open(instance);
        try {
            execution.throwIfLeaseLost();
            const bytes = await loadOfficialManifest(this.bootstrap.providers, target);
            execution.throwIfLeaseLost();
            await importProviderManifest(
                bytes,
                [this.bootstrap.providers],
                lease.resource.gateway.releases,
                lease.resource.gateway.manifests,
            );
            execution.throwIfLeaseLost();
        } finally {
            lease.release();
        }
    }

    async close(): Promise<void> {
        this.#closing = true;
        try {
            try {
                await this.#documentation.stop();
            } finally {
                try {
                    await this.#instances.close();
                } finally {
                    await this.#documentation.close();
                }
            }
        } finally {
            await this.#verification.close();
            this.#registryVectors.clear();
        }
    }

    startDocumentation(): void {
        this.#documentation.start();
    }

    async recoverOperations(
        instances: AsyncIterable<ProviderInstanceRecord>,
        hasPending: (instance: ProviderInstanceRecord) => Promise<boolean>,
        limit = 100,
    ): Promise<number> {
        if (this.#closing) {
            return 0;
        }
        let recovered = 0;
        for await (const instance of instances) {
            if (this.#closing) {
                break;
            }
            if (instance.status !== "ready" || !(await hasPending(instance))) {
                continue;
            }
            const current = await this.instances.get(instance.id);
            if (this.#closing) {
                break;
            }
            if (current?.status !== "ready") {
                continue;
            }
            const lease = await this.open(current);
            try {
                recovered += await lease.resource.operations.recover(limit);
            } finally {
                lease.release();
            }
        }
        return recovered;
    }

    private async open(instance: ProviderInstanceRecord): Promise<ResourceLease<InstanceComposition>> {
        const key = compositionKey(instance);
        this.#records.set(key, instance);
        try {
            return await this.#instances.acquire(key);
        } finally {
            this.#records.delete(key);
        }
    }

    private async createComposition(
        instance: ProviderInstanceRecord,
        lifetime: ResourceLifetime,
    ): Promise<InstanceComposition> {
        const startedAt = performance.now();
        const credentialsStartedAt = performance.now();
        const credentials = await this.credentials.read(instance.id);
        const bootstrapReadMs = performance.now() - credentialsStartedAt;
        if (!credentials) {
            throw new Error(`Provider instance credentials are unavailable: ${instance.id}`);
        }
        const repository = repositoryTransport(instance);
        const diagnostics = createInstanceDiagnostics(instance.id, this.logger.child({ instanceId: instance.id }));
        const instanceLogger = diagnostics.logger;
        const request = createCorrelatedRepositoryFetch(this.transport?.request, instanceLogger);
        const providerSource = new HttpProviderRepository(repository.id, repository.url, {
            request,
            allowInsecureHttp: repository.allowInsecureHttp,
        });
        const collectionSource = new HttpCollectionRepository(repository.id, repository.url, {
            verifier: this.#verification,
            request,
            allowInsecureHttp: repository.allowInsecureHttp,
        });
        const filesDirectory = join(this.env.CMS_FILES_DIR, instance.storageKey);
        await mkdir(filesDirectory, { recursive: true, mode: 0o700 });
        const storesStartedAt = performance.now();
        const stores = await createProviderStores(
            {
                instanceId: instance.id,
                CMS_SESSION_SECRET: credentials.sessionSecret,
                CMS_KEK: {
                    activeKeyId: "instance",
                    keysHex: { instance: credentials.kekHex },
                    rotateOnStart: false,
                },
                MONGO_URL: instanceMongoUrl(this.env.MONGO_URL, instance.storageKey),
                CMS_FILES_DIR: filesDirectory,
                CMS_PUBLIC_URL: instance.cmsUrl,
            },
            instanceLogger,
            () => this.#documentation.request(instance, true),
            this.#verification,
        );
        const storesMs = performance.now() - storesStartedAt;
        let sources: NativeInstanceSourceHost | undefined;
        let operations: ProviderOperationExecutor | undefined;
        let operationRecovery: RecoverySupervisor | undefined;
        let formsRecovery: RecoverySupervisor | undefined;
        let automationRecovery: RecoverySupervisor | undefined;
        let accountEventsRuntime: ReturnType<typeof composeAccountEvents> | undefined;
        let eventRuntime: Awaited<ReturnType<typeof composeEvents>> | undefined;
        let workflowRuntime: Awaited<ReturnType<typeof composeWorkflows>> | undefined;
        let formsRuntime: Awaited<ReturnType<typeof composeForms>> | undefined;
        let documentation: CmsDocumentation | undefined;
        let documentationTimer: ReturnType<typeof setInterval> | undefined;
        let registry: Awaited<ReturnType<typeof createInstanceRepository>> | undefined;
        try {
            const sourceScope = { instanceId: instance.id, siteId: SITE_ID };
            const sourceGateway = await createNativeSourceGateway({
                db: stores.db,
                scope: sourceScope,
                credentials: this.native.credentials,
                active: async () => {
                    const current = await this.native.readInstance(instance.id);
                    return (
                        !maintenancePaused() && current?.status === "ready" && current.revision === instance.revision
                    );
                },
                network: this.native.network,
            });
            const nativeSelected = await sourceGateway.selections.current(sourceScope);
            const installed = instance.status === "ready" || instance.status === "disabled";
            const plan = installed
                ? await installedSourcePlan(instance, sourceGateway, this.support, this.env.ULVIA_PROVIDER_PUBLIC_URL)
                : instance.systemPlan;
            if (!plan) {
                throw new Error("A system Source plan is required");
            }
            const contracts = installed
                ? await systemSourceApis(plan, sourceGateway.sources)
                : (await this.provisioningExecution(instance, stores)).contracts;
            const report = providerReport(instance, plan, this.support.buildVersion);
            const registryPin = plan.contracts.find(({ contractId }) => contractId === "ulvia/repository");
            if (registryPin) {
                registry = await createInstanceRepository(
                    stores,
                    filesDirectory,
                    instance.id,
                    this.#documentation.model,
                    this.#registryVectors,
                    this.#verification,
                    this.env.ULVIA_REPOSITORY_ARCHIVE_RETENTION_DAYS ?? 30,
                );
            }
            const readReport = async (endpoint: string, token: string, source?: ProviderManifest["source"]) =>
                endpoint === this.env.ULVIA_PROVIDER_PUBLIC_URL && token === credentials.invocationSecret
                    ? sourceReport(instance, plan, this.support, stores.sourceReleases, source)
                    : readRemoteProviderReport(endpoint, token, this.transport?.network, source);
            const gateway = await createProviderGateway(
                stores,
                SITE_ID,
                {
                    readReport,
                    reportFailure: (installationId, error) =>
                        instanceLogger.warn("provider.observation.refresh.failed", { installationId }, error),
                },
                this.transport?.network,
            );
            const nativeCode = this.support.sources.map(parseSourceReference);
            const accessCode = nativeCode.find(({ sourceId }) => sourceId === "ulvia/cms.access");
            if (nativeSelected && !accessCode) {
                throw new Error("Native Access code is unavailable");
            }
            const machine = (sourceId: string) =>
                localSourceMachine({
                    gateway: sourceGateway,
                    credentials: this.native.credentials,
                    code: nativeCode,
                    sourceId,
                    authorityId: this.support.providerId,
                    endpoint: this.env.ULVIA_PROVIDER_PUBLIC_URL,
                });
            const accessMachine = accessCode ? machine("ulvia/cms.access") : undefined;
            if (plan.contracts.some((pin) => pin.contractId === "ulvia/cms.events")) {
                eventRuntime = nativeSelected
                    ? await composeNativeEvents(stores, sourceGateway, this.support.providerId)
                    : await composeEvents({
                          stores,
                          gateway,
                          instanceId: instance.id,
                          providerId: this.support.providerId,
                          administrator: workflowAuthority(gateway, instance.id, this.support.providerId).administrator,
                      });
            }
            const accessEvents =
                contracts
                    .find(({ release }) => release.contractId === "ulvia/cms.access")
                    ?.events.map(({ definition }) => definition.id) ?? [];
            stores.configureAccountEvents(accessEvents);
            if (accessEvents.length) {
                if (!eventRuntime) {
                    throw new Error("Access business Events require selected Events");
                }
                accountEventsRuntime = nativeSelected
                    ? composeNativeAccountEvents(stores, sourceGateway, accessMachine!)
                    : composeAccountEvents({
                          stores,
                          gateway,
                          events: eventRuntime.services,
                          instanceId: instance.id,
                          providerId: this.support.providerId,
                      });
            }
            if (plan.contracts.some((pin) => pin.contractId === "ulvia/cms.workflows")) {
                if (!eventRuntime) {
                    throw new Error("Workflow requires selected Events");
                }
                const source = new HttpRepositoryDiscovery(repository.id, repository.url, {
                    request,
                    allowInsecureHttp: repository.allowInsecureHttp,
                });
                const artifacts: WorkflowServices["artifacts"] = {
                    async read(reference) {
                        if (reference.repositoryId !== source.id) {
                            throw new WorkflowError("INVALID_INPUT");
                        }
                        const bytes = await source.read({
                            kind: "workflow",
                            publisherId: reference.publisherId,
                            id: reference.workflowId,
                            version: reference.version,
                            digest: reference.digest,
                        });
                        return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
                    },
                };
                workflowRuntime = nativeSelected
                    ? await composeNativeWorkflows({
                          stores,
                          gateway: sourceGateway,
                          machine: machine("ulvia/cms.workflows"),
                          code: nativeCode,
                          authorityId: this.support.providerId,
                          artifacts,
                      })
                    : await composeWorkflows({
                          events: eventRuntime.services,
                          stores,
                          gateway,
                          instanceId: instance.id,
                          providerId: this.support.providerId,
                          artifacts,
                      });
            }
            if (plan.contracts.some((pin) => pin.contractId === "ulvia/cms.forms")) {
                formsRuntime = nativeSelected
                    ? composeNativeForms(stores, sourceGateway, machine("ulvia/cms.forms"))
                    : await composeForms({
                          events: eventRuntime?.services,
                          instanceId: instance.id,
                          providerId: this.support.providerId,
                          stores,
                          gateway,
                          connections: new ProviderConnections(stores.providerConnections, this.transport?.network),
                      });
            }
            const managementForPlan = (plan: ExecutionPlan, execution?: ProviderInstanceTransitionExecution) => {
                const retention = createProviderRetention(gateway, stores.upgradeStorage, plan, instance.id);
                return new ProviderManagement(gateway, stores.contractSecrets.installations, {
                    sourceCatalogue: stores.sourceReleases,
                    retention: execution
                        ? compatibleTransitionRetention(retention, gateway, instance.id, plan, execution)
                        : retention,
                    sources: [providerSource],
                    drafts: stores.connectionDrafts,
                    readReport: async (endpoint, token, source) =>
                        endpoint === this.env.ULVIA_PROVIDER_PUBLIC_URL && token === credentials.invocationSecret
                            ? sourceReport(instance, plan, this.support, stores.sourceReleases, source)
                            : readRemoteProviderReport(endpoint, token, this.transport?.network, source),
                });
            };
            const management = managementForPlan(plan);
            const providerOperations = new MongoProviderOperationStore(stores.db);
            await providerOperations.init();
            const instanceOperations = new ProviderOperationExecutor(providerOperations, undefined, {
                contracts,
                retainResource: lifetime.retain,
                onFailure: (observation, error) => {
                    const attributes = { instanceId: instance.id, ...observation };
                    if (observation.kind === "handler-unavailable" || observation.kind === "handler-rejected") {
                        instanceLogger.warn("provider.operation.failed", attributes);
                    } else {
                        instanceLogger.error("provider.operation.failed", attributes, error);
                    }
                },
            });
            operations = instanceOperations;
            const dispatcher = new DefaultProviderCapabilityDispatcher(contracts);
            const providerConnections = new ProviderConnections(stores.providerConnections, this.transport?.network);
            const officialPairing = new ProviderPairing(
                stores,
                gateway,
                instance.gatewayUrl,
                {
                    endpoint: this.env.ULVIA_PROVIDER_PUBLIC_URL,
                    instanceId: instance.id,
                    providerId: plan.manifest.providerId,
                    connections: providerConnections,
                },
                this.transport?.network,
            );
            const accountTemplates = nativeSelected
                ? composeNativeAccountTemplates(stores, sourceGateway, accessMachine!, nativeCode)
                : composeAccountTemplates(stores, gateway, providerConnections, instance.id);
            const authentication = await createInstanceAuth(
                stores,
                instance.cmsUrl,
                accountTemplates.accountEmailTemplates,
                accountTemplates.emailer,
            );
            const fileWorkspace = new CmsFileWorkspace(
                stores.providerFiles,
                stores.contractSecrets.files,
                instance.cmsUrl,
            );
            const authoring = createRepositoryAuthoring(
                stores,
                filesDirectory,
                repository.url,
                collectionSource,
                fileWorkspace,
                repository.allowInsecureHttp,
                request,
            );
            const requestDocumentation = () => this.#documentation.request(instance);
            documentation = nativeSelected
                ? createInstanceDocumentation(
                      stores.db,
                      { scope: sourceScope, selections: sourceGateway.selections, sources: stores.sourceReleases },
                      this.#documentation.model,
                      requestDocumentation,
                  )
                : await createPredecessorInstanceDocumentation(stores, this.#documentation.model, requestDocumentation);
            const instanceDocumentation = documentation;
            const keyedExecution = new DurableKeyedExecution(
                new MongoKeyedReceiptStore(stores.db),
                {
                    providerId: plan.manifest.providerId,
                    siteId: SITE_ID,
                    instanceId: instance.id,
                },
                lifetime.retain,
            );
            const delivery = createPublicDelivery(stores, gateway, instance.cmsUrl, this.transport?.network);
            const captures = createCaptureServices(stores, delivery, collectionSource, this.env.ULVIA_CAPTURE_SOCKET);
            const businessDependencies: UlviaProviderDependencies = {
                ...stores,
                governance: nativeSelected
                    ? nativeAccessGovernance(stores.db, sourceGateway.identities, this.support.providerId)
                    : gateway,
                ...(registry ? { withUserDeletion: registry.withUserDeletion } : {}),
                documentation: instanceDocumentation,
                repositoryDiscovery: new RepositoryDiscovery([
                    new HttpRepositoryDiscovery(repository.id, repository.url, {
                        request,
                        allowInsecureHttp: repository.allowInsecureHttp,
                    }),
                ]),
                ...delivery,
                ...captures,
                authoring,
                repository: registry?.service,
                providerConnections,
                initialization: stores.createInitialization(collectionSource),
                repositorySettings: createRepositorySettings({
                    instanceId: instance.id,
                    instances: this.instances,
                    enabled: async () => {
                        const route = await sourceGateway.routes.resolve(sourceScope, "ulvia/repository");
                        const installed = route?.installation.installation;
                        return Boolean(
                            registryPin &&
                                installed &&
                                installed.authorityId === this.support.providerId &&
                                installed.endpoint === this.env.ULVIA_PROVIDER_PUBLIC_URL &&
                                installed.accountId === instance.id &&
                                installed.approval.source.sourceId === "ulvia/repository" &&
                                installed.status === "enabled",
                        );
                    },
                    create: async (instance, expectedRevision, administratorId) => {
                        if (!this.repositoryCreation) {
                            throw new Error("Registry creation is unavailable");
                        }
                        return this.repositoryCreation.create(instance, expectedRevision, administratorId);
                    },
                    creation: async (instance) => ({
                        status: (await this.repositoryCreation?.read(instance))?.status ?? "none",
                    }),
                }),
                hosting: this.hosting,
                monitoring: this.monitoring,
                emailer: stores.emailer,
                formsServices: formsRuntime?.services,
                eventServices: eventRuntime?.services,
                workflowServices: workflowRuntime?.services,
                secrets: stores.cmsSecrets,
                files: stores.providerFiles,
                workspace: fileWorkspace,
                sitemapStore: stores.sitemapStore,
                logger: instanceLogger.child({ component: "content-delivery" }),
                accountEventProfiles: { get: (reference) => stores.accountEvents.profile(reference) },
                accountEmailTemplates: accountTemplates.accountEmailTemplates,
                authentication: authentication.auth,
                accountLifecycle: authentication.accountLifecycle,
            };
            const businessManagement = {
                ...createProtectedProviderManagement(management, instance, plan),
                administration: providerAdministration(
                    stores,
                    gateway,
                    management,
                    instance.gatewayUrl,
                    this.transport?.network,
                ),
            };
            const collectionSources = new CollectionSources(
                stores.collections,
                [collectionSource],
                this.#verification,
                this.#collectionCaches,
            );
            await registerOfficialProviderCapabilities(
                dispatcher,
                businessDependencies,
                gateway,
                instanceOperations,
                businessManagement,
                collectionSources,
                plan.contracts,
                {
                    providerId: plan.manifest.providerId,
                    scope: { siteId: SITE_ID, instanceId: instance.id },
                    executeKeyed: keyedExecution.execute,
                },
            );
            const nativeStores = {
                ...stores,
                repo: nativeContentRepository(stores, sourceScope, sourceGateway.routes),
            };
            const nativeDelivery = createNativeContentDelivery(
                nativeStores,
                sourceGateway,
                this.native.credentials,
                instance.cmsUrl,
            );
            if (nativeSelected) {
                configureNativeMaintenancePages(nativeStores, sourceGateway, instance.cmsUrl);
            }
            const nativeCaptures = createCaptureServices(
                nativeStores,
                nativeDelivery,
                collectionSource,
                this.env.ULVIA_CAPTURE_SOCKET,
            );
            const nativeServices = prepareOfficialSourceServices(
                { ...businessDependencies, repo: nativeStores.repo, ...nativeDelivery, ...nativeCaptures },
                gateway,
                instanceOperations,
                businessManagement,
                collectionSources,
            );
            sources = new NativeInstanceSourceHost({
                gateway: sourceGateway,
                credentials: this.native.credentials,
                scope: sourceScope,
                endpoint: this.env.ULVIA_PROVIDER_PUBLIC_URL,
                accountId: instance.id,
                label: instance.label,
                authorityId: this.support.providerId,
                build: this.native.build,
                services: {
                    ...nativeServices,
                    sourceCapabilities: nativeSourceCapabilities(sourceScope, sourceGateway.routes),
                    sourceAdministration: nativeSourceAdministration(
                        sourceGateway,
                        stores.upgradeStorage,
                        this.support.providerId,
                        plan.contracts.map(({ contractId }) => contractId),
                    ),
                },
                execution: {
                    logger: instanceLogger,
                    executeKeyed: keyedExecution.execute,
                    operations: createSourceOperationAdapter(instanceOperations),
                    schemaVersions: new MongoSourceSchemaVersions(stores.db, sourceScope),
                },
                mount: createOfficialSource,
                clock: () => new Date().toISOString(),
                retain: lifetime.retain,
                reportFailure: (error) => instanceLogger.warn("source.observation.refresh.failed", {}, error),
            });
            await sources.activate();
            operationRecovery = new RecoverySupervisor(
                (limit) => instanceOperations.recover(limit),
                undefined,
                undefined,
                (error) =>
                    instanceLogger.error("provider.operation.recovery.failed", { instanceId: instance.id }, error),
            );
            await operationRecovery.start(false);
            if (formsRuntime) {
                formsRecovery = new RecoverySupervisor(
                    () => formsRuntime!.tick(),
                    10000,
                    25,
                    (error) => instanceLogger.error("forms.recovery.failed", {}, error),
                );
                await formsRecovery.start(false);
            }
            if (eventRuntime || workflowRuntime || accountEventsRuntime) {
                automationRecovery = new RecoverySupervisor(
                    async (limit) => {
                        return (
                            ((await accountEventsRuntime?.tick()) ?? 0) +
                            ((await eventRuntime?.recover(limit)) ?? 0) +
                            ((await workflowRuntime?.tick(limit)) ?? 0)
                        );
                    },
                    5000,
                    25,
                    (error) => instanceLogger.error("automation.recovery.failed", {}, error),
                );
                await automationRecovery.start(false);
            }
            if (installed) {
                connectInstanceDiagnostics(
                    diagnostics,
                    stores,
                    sourceGateway,
                    this.support.providerId,
                    this.env.ULVIA_PROVIDER_PUBLIC_URL,
                );
            }
            const composition = {
                sources,
                sourceGateway,
                stores,
                gateway,
                documentation: instanceDocumentation,
                management,
                managementForPlan,
                administrators: gateway.administrators,
                operations: instanceOperations,
                initializeAccountTemplates: accountTemplates.initialize,
                pairOfficialProvider: async () => {
                    const state = await management.list();
                    const official = state.installations.find(
                        (item) => item.providerId === plan.manifest.providerId && item.accountId === instance.id,
                    );
                    if (!official) {
                        throw new Error("Official Provider installation is unavailable for pairing");
                    }
                    const current = await stores.installations.get({ siteId: SITE_ID, installationId: official.id });
                    if (!current) {
                        throw new Error("Official Provider installation disappeared before pairing");
                    }
                    await officialPairing.configure(
                        { installationId: official.id, expectedRevision: current.revision },
                        "system:provider-provisioner",
                    );
                },
                ensureProviderReady: async () => {
                    if (!(await sourceGateway.routes.resolve(sourceScope, "ulvia/cms.installations"))) {
                        throw new Error("Native Installations is unavailable");
                    }
                },
                close: () =>
                    closeInstanceComposition({
                        sources,
                        documentationTimer,
                        recovery: operationRecovery,
                        automationRecovery,
                        accounts: accountEventsRuntime,
                        events: eventRuntime,
                        workflows: workflowRuntime,
                        formsRecovery,
                        forms: formsRuntime,
                        operations,
                        registry,
                        documentation: instanceDocumentation,
                        diagnostics: diagnostics.collector,
                        stores,
                    }),
                runtime: {
                    contracts,
                    siteId: SITE_ID,
                    logger: instanceLogger,
                    report,
                    readSourceReport: async (pin: SourceExecutionRelease) => {
                        try {
                            return await sourceReport(instance, plan, this.support, stores.sourceReleases, pin);
                        } catch {
                            return null;
                        }
                    },
                    dispatcher,
                    schemaVersions: new MongoSchemaVersions(stores.db),
                    authorizeInvocation: createNativeInvocationAuthorizer({
                        siteId: SITE_ID,
                        report,
                        releases: stores.releases,
                        executionState: stores.executionState,
                    }),
                },
            };
            instanceLogger.info("provider.instance.composition.created", {
                instanceId: instance.id,
                bootstrapReadMs: roundDuration(bootstrapReadMs),
                storesMs: roundDuration(storesMs),
                assemblyMs: roundDuration(performance.now() - startedAt - bootstrapReadMs - storesMs),
                durationMs: roundDuration(performance.now() - startedAt),
            });
            documentationTimer = setInterval(() => this.#documentation.request(instance), 6 * 60 * 60_000);
            documentationTimer.unref();
            this.#documentation.request(instance);
            return composition;
        } catch (error) {
            try {
                await closeInstanceComposition({
                    sources,
                    documentationTimer,
                    recovery: operationRecovery,
                    automationRecovery,
                    accounts: accountEventsRuntime,
                    events: eventRuntime,
                    workflows: workflowRuntime,
                    formsRecovery,
                    forms: formsRuntime,
                    operations,
                    registry,
                    documentation,
                    diagnostics: diagnostics.collector,
                    stores,
                });
            } catch (cleanupError) {
                throw new AggregateError([error, cleanupError], "Provider instance composition failed");
            }
            throw error;
        }
    }
    private async provisioningExecution(instance: ProviderInstanceRecord, stores: ProviderStores) {
        const plan = instance.systemPlan;
        if (!plan) {
            throw new Error("Unfinished legacy provisioning requires its original Provider image");
        }
        for (const pin of plan.contracts) {
            this.support.assert(pin, `provisioning:${instance.id}`);
        }
        return {
            plan,
            contracts:
                instance.status === "upgrading"
                    ? await readStoredPlan(plan, stores, this.support)
                    : await this.system.contracts(plan),
            report: providerReport(instance, plan, this.support.buildVersion),
        };
    }

    private reportRuntimeTiming(instanceId: string, openMs: number, readyMs: number): void {
        const durationMs = openMs + readyMs;
        const attributes = {
            instanceId,
            openMs: roundDuration(openMs),
            observationMs: roundDuration(readyMs),
            durationMs: roundDuration(durationMs),
        };
        if (durationMs >= 50) {
            this.logger.info("provider.instance.runtime.ready", attributes);
            return;
        }
        this.logger.debug("provider.instance.runtime.ready", attributes);
    }
}

function roundDuration(value: number): number {
    return Math.round(value * 100) / 100;
}

function compositionKey(instance: ProviderInstanceRecord): string {
    return `${instance.id}\0${instance.revision}`;
}

import { DurableKeyedExecution } from "../../provider-operations/keyed/DurableKeyedExecution";
import { MongoKeyedReceiptStore } from "../../provider-operations/keyed/MongoKeyedReceiptStore";
