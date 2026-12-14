import { MongoAdministratorGrantStore } from "@bernouy/cms-gateway/access/mongo";
import { PredecessorFixtureHost } from "./bootstrap/sources/predecessor";
import { MongoSourceInstanceReader } from "../../src/runtime/authentication/sources/registry";
import { ClusterLogs } from "@bernouy/observability/cluster";
import { MetricsWindow } from "@bernouy/monitoring";
import { processSampler } from "../../src/runtime/gateway/operator/process";
import { clusterJournalDirectory } from "../../src/runtime/gateway/operator/journals";
import { MongoSourceCredentialStore } from "@bernouy/cms-gateway/source/credentials/mongo";
import { createNativeSourceIngress } from "../../src/runtime/authentication/sources/ingress";
import { createSourceInstanceAuthentication } from "../../src/runtime/authentication/sources";
import { maintenancePaused } from "../../src/runtime/recovery/maintenance";
import { createRoutingRuntime } from "../../src/runtime/instances/system/hosting/routingRuntime";
import { createTlsRuntime } from "../../src/runtime/instances/system/hosting/tlsRuntime";
import { mountUlviaProvider } from "../../src/runtime/gateway/mountUlviaProvider";
import { ProviderInstanceAuthenticator } from "../../src/runtime/authentication/ProviderInstanceAuthenticator";
import { MongoInstanceAuthenticationReader } from "../../src/runtime/authentication/material/MongoInstanceAuthenticationReader";
import { randomBytes } from "node:crypto";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MongoClient } from "mongodb";
import { ValidatingSecretStore } from "@bernouy/secret-store";
import { EncryptedMongoSecretStore } from "@bernouy/secret-store/mongo";
import { OfficialInstanceProvisioner, ProviderInstanceLifecycle } from "@bernouy/hosting/instances";
import { NOOP_LOGGER } from "@bernouy/logging";
import { readProviderRuntimeEnv } from "../../src/runtimeEnv";
import { createEnvelopeSecretCrypto } from "../../src/runtime/stores/envelopeCrypto";
import { instanceDatabaseName } from "../../src/runtime/stores/storageRoots";
import { EncryptedInstanceCredentials } from "../../src/runtime/authentication/EncryptedInstanceCredentials";
import { MongoInstanceCredentialStore } from "../../src/runtime/authentication/MongoInstanceCredentialStore";
import { MongoProviderInstanceRegistry } from "../../src/runtime/instances/MongoProviderInstanceRegistry";
import { MongoInstanceTransitionStore } from "../../src/runtime/instances/MongoInstanceTransitionStore";
import { ProviderInstanceHost } from "../../src/runtime/instances/composition/ProviderInstanceHost";
import { bundledBootstrapSources } from "../../src/runtime/instances/system/bootstrap";
import { SystemBootstrap } from "../../src/runtime/instances/system/execution/SystemBootstrap";
import { ProviderExecutionSupport } from "../../src/runtime/instances/system/execution/validation/support";
import { composeHosting } from "../../src/runtime/instances/system/hosting/compose";
import { authorizeHostedCreation } from "../../src/runtime/instances/system/hosting/creationAuthority";
import { readHostingConfiguration } from "../../src/runtime/instances/system/hosting/configuration";
import { MongoSiteUpgradeStorage } from "@bernouy/repository/upgrades/mongo";

export async function hostingRuntimeFixture(
    mongoUrl: string,
    predecessor = false,
    execution?: { origin: string; profile(root: string): Promise<string> },
) {
    const root = await mkdtemp(join(tmpdir(), "ulvia-hosting-runtime-"));
    const url = new URL(mongoUrl);
    url.pathname = `/ulvia_hosting_runtime_${crypto.randomUUID().replaceAll("-", "")}`;
    const client = new MongoClient(url.href);
    await client.connect();
    const db = client.db();
    const bootstrapFile = join(root, "operator.json");
    const modelDirectory = join(root, "empty-model");
    await mkdir(modelDirectory);
    await writeFile(
        bootstrapFile,
        JSON.stringify({ email: "operator@example.test", password: "protected-operator-password" }),
        { mode: 0o600 },
    );
    // Model the Agent laboratory's host process and Docker-only logical origin.
    const bridgeAddress = "10.253.10.1";
    const env = readProviderRuntimeEnv({
        ULVIA_PROVIDER_PUBLIC_URL: execution ? "http://ulvia-provider:5103" : "http://127.0.0.1:5103",
        ...(execution ? { ULVIA_EXECUTION_PROFILE_FILE: await execution.profile(root) } : {}),
        ULVIA_PROVIDER_HOST: execution ? bridgeAddress : "127.0.0.1",
        ULVIA_PROVIDER_OPERATOR_TOKEN: randomBytes(32).toString("base64url"),
        MONGO_URL: url.href,
        CMS_FILES_DIR: root,
        CMS_SESSION_SECRET: randomBytes(32).toString("base64url"),
        CMS_KEK_ACTIVE_ID: "test",
        CMS_KEK_RING_JSON: JSON.stringify({ test: randomBytes(32).toString("hex") }),
        ULVIA_EMBEDDING_MODEL_DIR: modelDirectory,
    });
    const secretCrypto = await createEnvelopeSecretCrypto(db, env.CMS_KEK);
    const secrets = new ValidatingSecretStore(
        new EncryptedMongoSecretStore({
            scopeId: "ulvia-provider-control",
            collection: db.collection("ulvia_provider_secrets"),
            secretCrypto,
        }),
    );
    const instances = new MongoProviderInstanceRegistry(db);
    const credentialStore = new MongoInstanceCredentialStore(db);
    const transitions = new MongoInstanceTransitionStore(db);
    await Promise.all([instances.init(), credentialStore.init(), transitions.init()]);
    const credentials = new EncryptedInstanceCredentials(credentialStore, secrets);
    const sourceCredentials = new MongoSourceCredentialStore(db, secretCrypto, () => new Date().toISOString());
    await sourceCredentials.init();
    const sources = bundledBootstrapSources();
    const system = new SystemBootstrap(sources, Boolean(env.ULVIA_EXECUTION_PROFILE_FILE));
    const Host = predecessor ? PredecessorFixtureHost : ProviderInstanceHost;
    const host = new Host(env, credentials, system, NOOP_LOGGER, new ProviderExecutionSupport(), instances, sources, {
        credentials: sourceCredentials,
        readInstance: (id) => new MongoSourceInstanceReader(db).current(id),
        network: {
            allowPrivateAddresses: true,
            ...(execution
                ? {
                      resolveAddresses: async () => {
                          throw new Error("Docker DNS unavailable on the host");
                      },
                      sendPinned: (pinned) => {
                          if (
                              pinned.url.origin !== env.ULVIA_PROVIDER_PUBLIC_URL ||
                              pinned.address.address !== bridgeAddress
                          ) {
                              throw new Error("Unexpected native Source destination");
                          }
                          return fetch(new URL(pinned.url.pathname + pinned.url.search, execution.origin), {
                              method: pinned.method,
                              headers: pinned.headers,
                              body: pinned.body,
                              signal: pinned.signal,
                              redirect: "manual",
                          });
                      },
                  }
                : {}),
        },
        build: { version: "1.0.0", digest: `sha256:${"a".repeat(64)}` },
    });
    const provisioner = new OfficialInstanceProvisioner(
        instances,
        transitions,
        (instance, transition, execution) => host.target(instance, transition, execution),
        {
            read: (id) => credentials.readAdministrator(id),
            clear: (id) => credentials.clearAdministrator(id),
            authorizeCreation: (actor) => authorizeHostedCreation(host, actor),
            authorizeExtension: async (instance, sub) =>
                (await new MongoAdministratorGrantStore(client.db(instanceDatabaseName(instance.storageKey))).get(sub))
                    .enabled,
        },
    );
    const lifecycle = new ProviderInstanceLifecycle(
        instances,
        credentials,
        provisioner,
        system,
        env.CMS_SESSION_SECRET,
    );
    const hosting = await composeHosting({
        resourceRevision: (storageKey) =>
            new MongoSiteUpgradeStorage(client.db(instanceDatabaseName(storageKey))).readResourceRevision("default"),
        db,
        host,
        instances,
        credentials,
        provisioner,
        system,
        lifecycle,
        idempotencySecret: env.CMS_SESSION_SECRET,
        logger: NOOP_LOGGER,
        configuration: readHostingConfiguration({
            ULVIA_CONTROL_ORIGIN: "http://control.localhost",
            ULVIA_EDGE_ROUTING_SECRET: "edge-test-secret".repeat(3),
            ULVIA_CONTROL_BOOTSTRAP_FILE: bootstrapFile,
        }),
    });
    host.hosting = hosting.services;
    host.monitoring = {
        authority: hosting.services.authority,
        logs: new ClusterLogs({
            directory: clusterJournalDirectory(client, instances),
            cursorKey: env.CMS_SESSION_SECRET,
            scopeId: "hosting-runtime-fixture",
        }),
        metrics: new MetricsWindow(),
        process: processSampler(),
    };
    return {
        env,
        db,
        client,
        instances,
        transitions,
        host,
        hosting,
        credentials,
        sourceCredentials,
        bootstrapFile,
        provisioner,
        startProvider: async (listenPort = env.ULVIA_PROVIDER_PORT, runtimeHost = host) => {
            const routing = await createRoutingRuntime(system, hosting.routing, "edge-test-secret".repeat(3));
            const tls = await createTlsRuntime(system, hosting.delivery.authority);
            return mountUlviaProvider({
                env: { ...env, ULVIA_PROVIDER_HOST: "127.0.0.1", ULVIA_PROVIDER_PORT: listenPort },
                host: runtimeHost,
                lifecycle,
                logger: NOOP_LOGGER,
                nativeSources: createNativeSourceIngress({
                    host: runtimeHost,
                    logger: NOOP_LOGGER,
                    authentication: createSourceInstanceAuthentication({
                        mongo: client,
                        instances: new MongoSourceInstanceReader(db),
                        credentials: sourceCredentials,
                        paused: maintenancePaused,
                    }),
                }),
                tls,
                authenticator: new ProviderInstanceAuthenticator(
                    new MongoInstanceAuthenticationReader(db, "ulvia-provider-control", secretCrypto),
                ),
                routing: { authority: hosting.routing, instances, authenticate: routing.authenticate },
            });
        },
        close: async () => {
            await hosting.delivery.stop();
            try {
                await host.close();
            } finally {
                for await (const instance of instances.scan()) {
                    await client.db(instanceDatabaseName(instance.storageKey)).dropDatabase();
                }
                await db.dropDatabase();
                await client.close();
                await rm(root, { recursive: true, force: true });
            }
        },
    };
}
