import { MongoAccountEventStore } from "@bernouy/auth/mongo";
import type { AccountEventRecording } from "@bernouy/auth";
import { EmailTemplates } from "@bernouy/email-templates";
import { MongoTemplateStore } from "@bernouy/email-templates/mongo";
import { MongoAccountEmailConfigurationStore } from "@bernouy/auth/mongo";
import { MongoInitializationStateStore } from "@bernouy/repository/collections/mongo";
import { initializationFactory } from "./collections/initialization";
import type { CollectionVerifier } from "@bernouy/repository/collections/sources";
import { observeSelectionCommits } from "./selections/notifications";
import { createCollectionUpgradeAnalysis } from "./collections/upgradeAnalysis";
import { CollectionStore } from "@bernouy/repository/collections/installations";
import { MongoCollectionStorage } from "@bernouy/repository/collections/mongo";
import { MongoSourceCatalogue } from "@bernouy/repository/sources/mongo";
import type { ReleaseCatalogue } from "@bernouy/repository/contracts/catalogue";
import { SourceApiCatalogue } from "@bernouy/repository/sources/execution";
import { withInstalledCollections } from "@bernouy/repository/collections/content";
import { CollectionUpgradeService } from "@bernouy/repository/collections/installations";
import {
    MongoSessionRepository,
    MongoAuthTokenStore,
    MongoLocalCredentialStore,
    MongoPatRepository,
    MongoUsersRepository,
} from "@bernouy/auth/mongo";
import { MongoRateLimiter } from "@bernouy/rate-limiter/mongo";
import { ValidatingContentRepository } from "@bernouy/content";
import { MongoContentRepository } from "@bernouy/content/mongo";
import { MongoSiteUpgradeStorage } from "@bernouy/repository/upgrades/mongo";
import { withSiteWriteFence } from "@bernouy/repository/upgrades";
import { createFieldCrypto } from "@bernouy/envelope-crypto/mongo";
import { ValidatingSecretStore } from "@bernouy/secret-store";
import { EncryptedMongoSecretStore } from "@bernouy/secret-store/mongo";
import { MongoClient } from "mongodb";
import { CmsObservability } from "@bernouy/observability";
import { MongoJournalStore } from "@bernouy/observability/mongo";
import type { RuntimeKekConfig } from "../../runtimeEnvKek";
import {
    CMS_REPOSITORY_FENCED_MUTATIONS,
    COLLECTION_STORE_FENCED_MUTATIONS,
    FILES_FENCED_MUTATIONS,
} from "./collections/siteWritePolicy";
import { createEnvelopeSecretCrypto } from "./envelopeCrypto";
import { CmsFilesService, CmsImageDerivatives } from "@bernouy/files";
import { MongoCmsFilesStore } from "@bernouy/files/mongo";
import { LocalFsBlobStore } from "@bernouy/blob-store/local-fs";
import { join } from "node:path";
import { SharpImageTransformer } from "@bernouy/image-processing/sharp";
import { MongoIdentityService } from "@bernouy/cms-gateway/identity/mongo";
import {
    MongoProviderExecutionStateReader,
    MongoContractSelectionStore,
    MongoProviderInstallationStore,
    MongoProviderManifestCatalogue,
} from "@bernouy/repository/providers/mongo";
import { CatalogueSelectionDependencies } from "@bernouy/repository/providers/selections";
import type { StoredContractSelections } from "@bernouy/ulvia-sources/execution/selections";
import { selectedSourceCapabilityResolver, selectedSourceSvgValidator } from "./selections/sourceCapabilities";
import { nativeSourceReaders } from "../gateway/native/sources/stores";
import { CatalogueSourceRouteResolver } from "@bernouy/cms-gateway/source";
import type { Logger } from "@bernouy/logging";
import { CmsSecrets } from "@bernouy/secrets";
import { MongoCmsSecretMetadataStore } from "@bernouy/secrets/mongo";
import { EncryptedProviderConnections } from "../gateway/providers/connections/EncryptedProviderConnections";
import { EncryptedConnectionDrafts } from "../gateway/providers/connections/EncryptedConnectionDrafts";
import { MongoCmsSecretResolutionReader } from "./secrets/MongoCmsSecretResolutionReader";
import { createContractSecretStores } from "./secrets/contractSecretStores";
import { ConfiguredSmtpEmailer } from "@bernouy/email-smtp/nodemailer";
import { MaintenancePages } from "../content/maintenance/MaintenancePages";
import { withMaintenancePages } from "../content/maintenance/storage";

const SCOPE_ID = "default";

export type ProviderStoreConfig = Readonly<{
    instanceId: string;
    MONGO_URL: string;
    CMS_KEK: RuntimeKekConfig;
    CMS_FILES_DIR: string;
    CMS_SESSION_SECRET: string;
    CMS_PUBLIC_URL: string;
}>;

export async function createProviderStores(
    env: ProviderStoreConfig,
    logger: Logger,
    onSelectionsCommitted?: (state: StoredContractSelections) => void,
    collectionVerifier?: CollectionVerifier,
) {
    const mongo = new MongoClient(env.MONGO_URL, { monitorCommands: true });
    await mongo.connect();
    const db = mongo.db();
    const templateStore = new MongoTemplateStore(db);
    await templateStore.init();
    const emailTemplates = new EmailTemplates(templateStore);
    const accountEmailConfiguration = new MongoAccountEmailConfigurationStore(db);
    const journal = new MongoJournalStore(db);
    await journal.init();
    const observability = new CmsObservability({
        store: journal,
        instanceId: env.instanceId,
        cursorKey: env.CMS_SESSION_SECRET,
    });
    const sourceReleases = new MongoSourceCatalogue(db);
    await sourceReleases.init();
    const releases: ReleaseCatalogue & Pick<SourceApiCatalogue, "readDocumentation"> = new SourceApiCatalogue(
        sourceReleases,
    );
    const manifests = new MongoProviderManifestCatalogue(db, releases);
    const maintenancePages = new MaintenancePages(db, SCOPE_ID);
    await maintenancePages.init();
    const upgradeStorage = withMaintenancePages(new MongoSiteUpgradeStorage(db), maintenancePages, logger);
    await upgradeStorage.init();
    const rawInstallations = new MongoProviderInstallationStore(db, manifests, () => new Date().toISOString());
    await rawInstallations.init();
    const installations = withSiteWriteFence(rawInstallations, upgradeStorage, SCOPE_ID, [
        "approve",
        "reapprove",
        "setStatus",
    ]);
    const selectionDependencies = new CatalogueSelectionDependencies(releases, manifests, installations);
    const rawSelectionStore = new MongoContractSelectionStore(db, selectionDependencies);
    const selectionStore = observeSelectionCommits(rawSelectionStore, logger, onSelectionsCommitted);
    const selections = withSiteWriteFence(selectionStore, upgradeStorage, SCOPE_ID, ["replace"]);
    const executionState = new MongoProviderExecutionStateReader(db, selections, installations);
    await executionState.init().catch(async (error) => {
        await mongo.close();
        throw error;
    });

    const secretCrypto = await createEnvelopeSecretCrypto(db, env.CMS_KEK).catch(async (error) => {
        await mongo.close();
        throw error;
    });
    const connectionDrafts = new EncryptedConnectionDrafts(db, secretCrypto, `provider-connections:${env.instanceId}`);
    await connectionDrafts.init();
    const fieldCrypto = await createFieldCrypto(SCOPE_ID, secretCrypto, db);

    const innerRepo = new MongoContentRepository(db);
    await innerRepo.init();
    const collectionStorage = new MongoCollectionStorage(db, undefined, collectionVerifier);
    await collectionStorage.init();
    const rawCollections = new CollectionStore(collectionStorage, releases);
    const upgradeCollections = rawCollections;
    const scope = { instanceId: env.instanceId, siteId: SCOPE_ID };
    const clock = () => new Date().toISOString();
    const readers = nativeSourceReaders(db, scope, clock);
    const routes = new CatalogueSourceRouteResolver({ ...readers, scope, now: clock });
    const validatedRepo = new ValidatingContentRepository(
        withInstalledCollections(innerRepo, upgradeCollections, SCOPE_ID),
        {
            resolveCapabilities: selectedSourceCapabilityResolver(scope, routes),
            requireQueryCapabilityResolution: true,
            validateSvgCapabilities: selectedSourceSvgValidator(scope, routes),
            requireSvgCapabilityResolution: true,
        },
    );
    const upgradeRepo = validatedRepo;
    const collectionUpgrades = new CollectionUpgradeService(upgradeRepo, upgradeCollections, upgradeStorage, {
        ...createCollectionUpgradeAnalysis(readers, releases),
        ...(collectionVerifier ? { verifyEvolution: collectionVerifier.evolution } : {}),
    });
    const repo = withSiteWriteFence(upgradeRepo, upgradeStorage, SCOPE_ID, CMS_REPOSITORY_FENCED_MUTATIONS, [
        "saveSiteBlocDraft",
    ]);
    const initializationState = new MongoInitializationStateStore(db);
    const createInitialization = initializationFactory(
        env.instanceId,
        initializationState,
        upgradeRepo,
        upgradeCollections,
        upgradeStorage,
        releases,
        collectionVerifier,
    );
    const collections = withSiteWriteFence(
        upgradeCollections,
        upgradeStorage,
        (_method, args) => String(args[0]),
        COLLECTION_STORE_FENCED_MUTATIONS,
    );
    const providerFilesStore = new MongoCmsFilesStore(db);
    await providerFilesStore.init();
    const signingKey = new Uint8Array(
        await crypto.subtle.digest("SHA-256", new TextEncoder().encode(env.CMS_SESSION_SECRET + ":cms-files")),
    );
    const providerBlobs = new LocalFsBlobStore(join(env.CMS_FILES_DIR, "blobs"));
    const providerFiles = withSiteWriteFence(
        new CmsFilesService({
            store: providerFilesStore,
            blobs: providerBlobs,
            signingKey,
            publicBaseUrl: env.CMS_PUBLIC_URL,
            derivatives: new CmsImageDerivatives({
                store: withSiteWriteFence(providerFilesStore, upgradeStorage, SCOPE_ID, ["putFile"]),
                blobs: providerBlobs,
                transformer: new SharpImageTransformer(),
                reportError: (error) => logger.error("file.image.derivative.failed", {}, error),
            }),
        }),
        upgradeStorage,
        SCOPE_ID,
        FILES_FENCED_MUTATIONS,
    );

    const accountEventTypes = new Set<string>();
    const accountEventRecording: AccountEventRecording = { enabled: (type) => accountEventTypes.has(type) };
    const accountEvents = new MongoAccountEventStore(db, "", fieldCrypto);
    await accountEvents.init().catch(async (error) => {
        await mongo.close();
        throw error;
    });
    const users = new MongoUsersRepository(db, fieldCrypto, { events: accountEventRecording });
    const credentials = new MongoLocalCredentialStore(db, fieldCrypto, { events: accountEventRecording });
    await credentials.init();
    const pats = new MongoPatRepository(db);
    await pats.init();
    const sessions = new MongoSessionRepository(db);
    await sessions.init();
    const authTokens = new MongoAuthTokenStore(db);
    await authTokens.init();
    const rateLimit = new MongoRateLimiter(db, { limit: 8, windowSeconds: 300 });
    await rateLimit.init();
    const secrets = new ValidatingSecretStore(
        new EncryptedMongoSecretStore({
            scopeId: SCOPE_ID,
            collection: db.collection("cms_secrets"),
            secretCrypto,
        }),
    );
    const secretMetadata = new MongoCmsSecretMetadataStore({
        secrets: db.collection("cms_secret_metadata"),
        namespaces: db.collection("cms_secret_namespaces"),
        namespaceKeys: db.collection("cms_secret_namespace_keys"),
    });
    await secretMetadata.init();
    const cmsSecrets = new CmsSecrets(secretMetadata, secrets, {
        resolutionReader: new MongoCmsSecretResolutionReader(db, SCOPE_ID, secretCrypto),
    });
    const contractSecrets = await createContractSecretStores(cmsSecrets, secrets);
    const emailer = new ConfiguredSmtpEmailer({ secrets: contractSecrets.smtpEmailer });
    const identities = new MongoIdentityService(db);
    await identities.init();

    return {
        logger,
        observability,
        emailTemplates,
        accountEmailConfiguration,
        connectionDrafts,
        providerConnections: new EncryptedProviderConnections(
            db,
            secretCrypto,
            `provider-return-connections:${env.instanceId}`,
        ),
        fieldCrypto,
        runtimeSessionSecret: env.CMS_SESSION_SECRET,
        collections,
        collectionUpgrades,
        initializationState,
        createInitialization,
        upgradeStorage,
        mongo,
        maintenancePages,
        db,
        contentPersistence: innerRepo,
        repo,
        providerFiles,
        users,
        credentials,
        accountEvents,
        prepareEmailVerificationEvidence: async (
            id: string,
            createdAt: string,
            method: "email-link" | "password-reset",
        ) =>
            accountEventRecording.enabled("account.email-verified")
                ? accountEvents.emailEvidence(id, createdAt, method)
                : { method, accountCreatedAt: createdAt },
        configureAccountEvents(types: readonly string[]) {
            accountEventTypes.clear();
            for (const type of types) {
                accountEventTypes.add(type);
            }
        },
        pats,
        sessions,
        authTokens,
        rateLimit,
        cmsSecrets,
        contractSecrets,
        emailer,
        identities,
        sourceReleases,
        releases,
        manifests,
        installations,
        selections,
        executionState,
        selectionChanges: { store: selectionStore, dependencies: selectionDependencies },
        sitemapStore: new LocalFsBlobStore(join(env.CMS_FILES_DIR, "sitemaps")),
        close: () => mongo.close(),
    };
}

export type ProviderStores = Awaited<ReturnType<typeof createProviderStores>>;
