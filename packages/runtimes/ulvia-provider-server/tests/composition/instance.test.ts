import { describe, expect, test } from "bun:test";
import type { SystemInstallationPlan, ProviderInstanceRecord } from "@bernouy/ulvia-provider";
import type { ProviderRuntimeEnv } from "../../src/runtimeEnv";
import type { InstanceComposition } from "../../src/runtime/instances/composition/ProviderInstanceHost";
import { createInstanceProvisioningTarget } from "../../src/runtime/instances/instanceProvisioning";

const SYSTEM_PLAN: SystemInstallationPlan = Object.freeze({
    manifest: Object.freeze({
        providerId: "ulvia/primary-provider",
        version: "0.3.0",
        digest: `sha256:${"a".repeat(64)}`,
    }),
    contracts: Object.freeze([
        Object.freeze({ contractId: "ulvia/cms.content", version: "1.0.0", digest: `sha256:${"b".repeat(64)}` }),
    ]),
});

test("the Provider owns every persistent instance service while remaining independent from Edge", async () => {
    const [entrypoint, stores] = await Promise.all([
        Bun.file(new URL("../../src/index.ts", import.meta.url)).text(),
        Bun.file(new URL("../../src/runtime/stores/providerStores.ts", import.meta.url)).text(),
    ]);

    expect(entrypoint).not.toContain("cms-edge-server");
    expect(entrypoint).not.toContain("cms-instance-runtime");
    expect(entrypoint).toContain(".recoverOperations(instances.scan()");
    expect(entrypoint).not.toContain("instances.list()");
    expect(stores).toContain("MongoAuthTokenStore");
    expect(stores).toContain("MongoRateLimiter");
    expect(stores).toContain("sitemapStore");
    expect(stores).toContain("CmsFilesService");
});

describe("official Provider connection provisioning", () => {
    test("reconnects an installation whose observation is incomplete", async () => {
        const calls: unknown[] = [];
        const target = connectionTarget({
            list: async () => ({ installations: [installation(null)], selected: [] }),
            preview: async (input: unknown) => {
                calls.push(input);
                return { ticket: "ticket" };
            },
            approve: async () => ({ observed: true }),
        });

        await target.connectProvider(SYSTEM_PLAN, execution());

        expect(calls).toEqual([expect.objectContaining({ installationId: "installation:official", revision: 4 })]);
    });

    test("fails the durable step when the Provider observation was not stored", async () => {
        const target = connectionTarget({
            list: async () => ({ installations: [installation(null)], selected: [] }),
            preview: async () => ({ ticket: "ticket" }),
            approve: async () => ({ observed: false }),
        });

        await expect(target.connectProvider(SYSTEM_PLAN, execution())).rejects.toThrow(
            "Official Provider observation was not persisted",
        );
    });

    test("does not restore a terminally revoked official installation", async () => {
        let previewed = false;
        const target = connectionTarget({
            list: async () => ({ installations: [{ ...installation(null), status: "revoked" }], selected: [] }),
            preview: async () => {
                previewed = true;
                return { ticket: "ticket" };
            },
        });

        await expect(target.connectProvider(SYSTEM_PLAN, execution())).rejects.toThrow(
            "was revoked and cannot be restored",
        );
        expect(previewed).toBe(false);
    });
});

test("official administrator provisioning writes the shared authority model", async () => {
    let granted: { sub: string; enabled: boolean } | undefined;
    const target = createInstanceProvisioningTarget({
        installAccountTemplates: true,
        instance: { id: "instance:official", storageKey: "instance-official" } as ProviderInstanceRecord,
        composition: {
            stores: {
                credentials: { getByEmail: async () => ({ sub: "administrator" }) },
            },
            administrators: {
                set: async (sub: string, enabled: boolean) => {
                    granted = { sub, enabled };
                    return { sub, enabled, revision: 1, bootstrap: false };
                },
            },
        } as unknown as InstanceComposition,
        env: {} as ProviderRuntimeEnv,
        credentials: { read: async () => null },
        providerSource: {} as never,
    });

    await target.initializeAdministrator(
        { email: "admin@example.test", password: "unused-existing-password" },
        execution(),
    );

    expect(granted).toEqual({ sub: "local:administrator", enabled: true });
});

function connectionTarget(management: Record<string, unknown>) {
    const instance = {
        id: "instance:official",
        storageKey: "instance-official",
    } as ProviderInstanceRecord;
    return createInstanceProvisioningTarget({
        installAccountTemplates: true,
        instance,
        composition: {
            management,
            managementForPlan: (plan: typeof SYSTEM_PLAN) => {
                expect(plan).toBe(SYSTEM_PLAN);
                return management;
            },
        } as unknown as InstanceComposition,
        env: { ULVIA_PROVIDER_PUBLIC_URL: "http://127.0.0.1:5103" } as ProviderRuntimeEnv,
        credentials: {
            read: async () => ({
                instanceAccessToken: "instance-token",
                invocationSecret: "invocation-secret",
                sessionSecret: "session-secret",
                kekHex: "0".repeat(64),
            }),
        },
        providerSource: {} as never,
    });
}

function installation(observedAt: string | null) {
    return {
        id: "installation:official",
        providerId: SYSTEM_PLAN.manifest.providerId,
        accountId: "instance:official",
        endpoint: "http://127.0.0.1:5103",
        status: "enabled",
        manifestVersion: SYSTEM_PLAN.manifest.version,
        manifestDigest: SYSTEM_PLAN.manifest.digest,
        revision: 4,
        observedAt,
        contracts: SYSTEM_PLAN.contracts.map((contract) => ({ ...contract, status: "ready" })),
    };
}

function execution() {
    return { signal: new AbortController().signal, throwIfLeaseLost: () => undefined };
}

test("fresh provisioning pairs the official return connection after selecting contracts", async () => {
    const steps: string[] = [];
    const selected = SYSTEM_PLAN.contracts.map((contract) => ({
        ...contract,
        installationId: "installation:official",
    }));
    const target = createInstanceProvisioningTarget({
        installAccountTemplates: true,
        instance: { id: "instance:official" } as ProviderInstanceRecord,
        composition: {
            management: {
                list: async () => {
                    steps.push("selections");
                    return { installations: [installation(new Date().toISOString())], selected };
                },
            },
            runtime: { report: { instanceId: "instance:official" } },
            gateway: {
                siteId: "default",
                selections: {
                    get: async () => ({
                        revision: 1,
                        plan: {
                            selections: selected,
                            authority: {
                                providers: [
                                    {
                                        installationId: "installation:official",
                                        manifestDigest: SYSTEM_PLAN.manifest.digest,
                                    },
                                ],
                            },
                        },
                    }),
                },
            },
            pairOfficialProvider: async () => {
                steps.push("paired");
            },
        } as unknown as InstanceComposition,
        env: {} as ProviderRuntimeEnv,
        credentials: {} as never,
        providerSource: {} as never,
    });
    await target.selectContracts(SYSTEM_PLAN, execution());
    expect(steps).toEqual(["selections", "paired"]);
});

import { isAgentRootInvocation } from "../../src/runtime/instances/composition/execution/agent/invocation";
import type { ProviderCapabilityInvocationContext } from "@bernouy/cms-gateway/provider/server";
test("Agents distinguishes the root Gateway continuation from incoming delegated, foreign and expired authority", () => {
    const now = 100000;
    const root: ProviderCapabilityInvocationContext = {
        siteId: "site",
        providerId: "provider",
        requestId: "request",
        contractVersion: "1.0.0",
        subjectId: "verified-alias",
        invocation: {
            contractId: "ulvia/agents",
            capabilityId: "runs.create",
            instanceId: "instance",
            bindingId: "http",
        },
        delegation: { ticket: "a".repeat(64), expiresAt: now + 14000 },
    };
    const check = (context: ProviderCapabilityInvocationContext) =>
        isAgentRootInvocation(context, "site", "instance", "provider", now);
    expect(check(root)).toBe(true);
    expect(check({ ...root, invocation: { ...root.invocation!, contractId: "ulvia/cms.agents" } })).toBe(false);
    expect(check({ ...root, invocation: { ...root.invocation!, contractId: "other/agents" } })).toBe(false);
    expect(check({ ...root, delegation: undefined })).toBe(true);
    for (const patch of [
        { sourceInstallationId: "other-provider" },
        { rootRequestId: "delegated-root" },
        { siteId: "other-site" },
        { providerId: "other-provider" },
        { subjectId: undefined },
        { controlAuthority: true as const },
        { systemServiceId: "machine" },
        { invocation: { ...root.invocation!, instanceId: "other-instance" } },
        { delegation: { ticket: "a".repeat(64), expiresAt: now - 1 } },
        { invocation: { ...root.invocation!, capabilityId: "conversations.create" } },
    ]) {
        expect(check({ ...root, ...patch })).toBe(false);
    }
});
