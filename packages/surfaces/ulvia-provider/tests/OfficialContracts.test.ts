import { installationFixturePorts } from "./execution/installations/mount";
import { InMemoryReleaseCatalogue, publishContractSet } from "@bernouy/repository/contracts/catalogue";
import { expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import {
    ProviderCapabilityDispatchError,
    ProviderOperationExecutor,
    DefaultProviderCapabilityDispatcher,
    MemoryProviderOperationStore,
    registerOfficialProviderCapabilities,
    type UlviaProviderDependencies,
    type CmsFileWorkspace,
} from "@bernouy/ulvia-provider";
import { admitContractBundleJson, parseContractReleaseJson, resolveContract } from "@bernouy/ulvia-contracts";
import type { ProviderManifestDigest } from "@bernouy/ulvia-providers";
import { signProviderInvocationToken, verifyProviderInvocationToken } from "@bernouy/cms-gateway/protocol";
import { BunRunner } from "@bernouy/http-runner";
import { serveForTest } from "@bernouy/http-runner/testing";
import { UlviaProvider } from "../src/exports/index";
import type { CmsFilesService } from "@bernouy/files";
import { CmsSecrets } from "@bernouy/secrets";
import { InMemoryCmsSecretMetadataStore } from "@bernouy/secrets/memory";
import { InMemorySecretStore } from "@bernouy/secret-store";
import { contentPorts } from "./capabilities/content/mount";
import { accessServices } from "./execution/machine/access/services";
import { NOOP_LOGGER } from "@bernouy/logging";
import { ConfiguredSmtpEmailer } from "@bernouy/email-smtp/nodemailer";

const TOKEN = "official-contract-matrix-token";
const ROUTES = [
    ["ulvia/cms.access", "list-users", "QUERY", "/list-users", {}],
    ["ulvia/cms.installations", "list-operations", "QUERY", "/operations", {}],
    ["ulvia/cms.content", "site.get", "GET", "/site", undefined],
    ["ulvia/cms.emailer.smtp", "smtp.configuration.get", "GET", "/configuration", undefined],
    ["ulvia/cms.files", "namespace.create", "POST", "/namespaces", { name: "Test", defaultVisibility: "private" }],
    ["ulvia/cms.secrets", "namespace.create", "POST", "/namespaces", { name: "Test" }],
    ["ulvia/cms.installations", "list-provider-installations", "GET", "/list-provider-installations", undefined],
] as const;

test("mounts and dispatches every official CMS contract release", async () => {
    const contracts = await Promise.all(
        [...new Set(ROUTES.map(([contractId]) => contractId))].map(loadOfficialContract),
    );
    const dispatcher = new DefaultProviderCapabilityDispatcher();
    for (const { release, resolved } of contracts) {
        for (const { definition: capability } of resolved.capabilities) {
            dispatcher.register(release.contractId, capability.id, async () => {
                throw new ProviderCapabilityDispatchError("CORE_UNAVAILABLE", 503);
            });
        }
    }
    expect(contracts.every(({ release }) => release.capabilities.length > 0)).toBe(true);
    const runner = new BunRunner();
    const runtime = {
        siteId: "site-a",
        contracts: contracts.map(({ resolved }) => resolved),
        dispatcher,
        report: report(contracts),
    };
    new UlviaProvider(runner, {
        logger: NOOP_LOGGER,
        authenticateControlToken: async (token) =>
            token === TOKEN ? { resource: runtime, release: () => undefined } : null,
        authenticateInvocationToken: async (token) => {
            try {
                const claims = verifyProviderInvocationToken(token, TOKEN);
                return claims.instanceId === runtime.report.instanceId
                    ? { lease: { resource: runtime, release: () => undefined }, claims }
                    : null;
            } catch {
                return null;
            }
        },
    });
    const server = serveForTest(runner);
    try {
        for (const [index, [contractId, capabilityId, method, path, body]] of ROUTES.entries()) {
            const requestId = `00000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`;
            const contractVersion = contracts.find(({ release }) => release.contractId === contractId)?.release.version;
            if (!contractVersion) {
                throw new Error(`Official contract is unavailable: ${contractId}`);
            }
            const response = await server.request(method, path, {
                headers: {
                    ...requestHeaders(requestId, contractId, contractVersion, capabilityId),
                    ...(body === undefined ? {} : { "content-type": "application/json" }),
                },
                ...(body === undefined ? {} : { body: JSON.stringify(body) }),
            });
            expect(response.status, `${contractId}/${capabilityId}`).toBe(503);
            expect(response.headers.get("content-language")).toBe("en");
            expect(await response.json()).toEqual({
                error: {
                    code: "CORE_UNAVAILABLE",
                    output: { message: "The service is temporarily unavailable. Try again later." },
                },
            });
        }
        const controlResponse = await server.request("GET", "/list-provider-installations", {
            headers: {
                Authorization: `Bearer ${TOKEN}`,
                "x-ulvia-request-id": "00000000-0000-4000-8000-000000000099",
                "x-ulvia-contract-id": "ulvia/cms.installations",
                "x-ulvia-contract-version": contracts.find(
                    ({ release }) => release.contractId === "ulvia/cms.installations",
                )!.release.version,
                "x-ulvia-capability-id": "list-provider-installations",
            },
        });
        expect(controlResponse.status).toBe(503);
        expect(
            (
                await server.request("POST", "/namespaces", {
                    headers: {
                        Authorization: `Bearer ${TOKEN}`,
                        "content-type": "application/json",
                        "x-ulvia-request-id": "00000000-0000-4000-8000-000000000100",
                        "x-ulvia-contract-id": "ulvia/cms.secrets",
                        "x-ulvia-contract-version": "1.0.0",
                        "x-ulvia-capability-id": "namespace.create",
                    },
                    body: '{"name":"Forbidden"}',
                })
            ).status,
        ).toBe(401);
    } finally {
        server.stop();
    }
});

test("the official adapters implement the complete declared capability matrix", async () => {
    const contracts = await Promise.all(
        [...new Set(ROUTES.map(([contractId]) => contractId))].map(loadOfficialContract),
    );
    const dispatcher = new DefaultProviderCapabilityDispatcher();
    const operations = new ProviderOperationExecutor(new MemoryProviderOperationStore());
    const secrets = new CmsSecrets(new InMemoryCmsSecretMetadataStore(), new InMemorySecretStore());
    const emailer = new ConfiguredSmtpEmailer({ secrets: new InMemorySecretStore() });
    const installations = installationFixturePorts({ gateway: accessServices().governance as never });
    await registerOfficialProviderCapabilities(
        dispatcher,
        {
            ...({} as UlviaProviderDependencies),
            ...installations,
            ...accessServices(),
            ...contentPorts(),
            repositoryDiscovery: installations.discovery as never,
            emailer,
            secrets,
            files: {} as CmsFilesService,
            workspace: {} as CmsFileWorkspace,
        },
        installations.gateway as never,
        operations,
        installations.management as never,
        undefined,
        contracts.map(({ release, digest }) => ({ contractId: release.contractId, version: release.version, digest })),
        smtpOptions(),
    );

    expect(() => dispatcher.seal(contracts.map(({ resolved }) => resolved))).not.toThrow();
});

function report(contracts: Awaited<ReturnType<typeof loadOfficialContract>>[]) {
    return {
        protocol: "ulvia-provider/v1" as const,
        providerId: "ulvia/primary-provider",
        instanceId: "instance:contract-matrix",
        account: { id: "contract-matrix", label: "Official contract matrix" },
        buildVersion: "0.1.0",
        manifest: { version: "0.1.0", digest: digest("a") },
        implementations: contracts.map(({ release, digest }) => ({
            contractId: release.contractId,
            version: release.version,
            digest,
            status: "ready" as const,
        })),
    };
}

let officialCatalogue: ReturnType<typeof loadOfficialCatalogue> | undefined;
async function loadOfficialContract(contractId: string) {
    // All cases consume the same immutable kit; dispatchers and services remain per-test.
    const { admissions, catalogue, implementations } = await (officialCatalogue ??= loadOfficialCatalogue());
    const pin = implementations.find((pin: { contractId: string }) => pin.contractId === contractId)!;
    const admission = admissions.find(({ digest }) => digest === pin.digest)!;
    return { ...admission, resolved: await resolveContract(catalogue, admission) };
}

async function loadOfficialCatalogue() {
    const root = resolve(import.meta.dir, "../../../runtimes/ulvia-cli/dist/bootstrap");
    const index = JSON.parse(await readFile(resolve(root, "index.json"), "utf8")) as {
        contracts: string[];
        provider: string;
    };
    const admissions = await Promise.all(
        index.contracts.map(async (path) => {
            const bytes = await readFile(resolve(root, path));
            const metadata = parseContractReleaseJson(bytes);
            return admitContractBundleJson(
                bytes,
                await Promise.all(
                    (metadata.documentation ?? []).map(async (document) => ({
                        id: `docs/${document.path}`,
                        bytes: await readFile(resolve(root, dirname(path), "docs", document.path)),
                    })),
                ),
            );
        }),
    );
    const catalogue = new InMemoryReleaseCatalogue();
    await publishContractSet(catalogue, admissions);
    const manifest = JSON.parse(await readFile(resolve(root, index.provider), "utf8"));
    return { admissions, catalogue, implementations: manifest.implementations };
}

function requestHeaders(
    requestId: string,
    contractId: string,
    contractVersion: string,
    capabilityId: string,
): Record<string, string> {
    const issuedAt = Math.floor(Date.now() / 1_000);
    const invocation = signProviderInvocationToken(TOKEN, {
        version: 1,
        requestId,
        instanceId: "instance:contract-matrix",
        contractId,
        contractVersion,
        capabilityId,
        issuedAt,
        expiresAt: issuedAt + 30,
    });
    return {
        Authorization: `Bearer ${invocation}`,
        "x-ulvia-request-id": requestId,
    };
}

function digest(character: string): ProviderManifestDigest {
    return `sha256:${character.repeat(64)}` as ProviderManifestDigest;
}

import { smtpOptions } from "./capabilities/email/fixture";
