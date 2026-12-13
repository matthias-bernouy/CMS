import { providerResponseTimeout } from "../../../src/runtime/gateway/providers/transport";
import { gatewayRoute } from "../../../../../../tests/integration/gateway/fixtures";
import { expect, test } from "bun:test";
import { CapabilityGateway } from "@bernouy/cms-gateway";
import { HttpGatewayTransport } from "@bernouy/cms-gateway/http";
import { NodeGatewayHttpNetwork } from "@bernouy/cms-gateway/http/node";
import { verifyProviderInvocationToken } from "@bernouy/cms-gateway/protocol";
import { specializedRoute } from "../../../../../../tests/integration/gateway/invocation/specialization/fixture";
import { createInvocationIssuer } from "../../../src/runtime/gateway/providers/authority/issueInvocation";

test("inherited calls cross the HTTP token broker with parent pins and concrete site grants", async () => {
    const f = await specializedRoute();
    const secret = "specialization-test-secret-" + "a".repeat(32);
    const grants = { default: "allow-selected" as const, denied: [] as { contractId: string; capabilityId: string }[] };
    const provenance: unknown[] = [];
    const issued: unknown[] = [];
    const requests: unknown[] = [];
    const issuer = createInvocationIssuer(
        "site-a",
        f.routes,
        { get: async () => ({ grants }) } as never,
        {
            consumeBudget: async () => true,
            authorize: async (target) => {
                provenance.push(target);
                return true;
            },
        },
        async () => secret,
    );
    const gateway = new CapabilityGateway({
        routes: f.routes,
        authorize: async () => true,
        transport: new HttpGatewayTransport({
            network: new NodeGatewayHttpNetwork({
                resolveAddresses: async () => [{ address: "8.8.8.8", family: 4 }],
                authorize: async (request) => {
                    if (request.authentication.kind !== "capability") {
                        throw new Error("Capability authorization required");
                    }
                    const result = await issuer({
                        ...request.authentication,
                        requestId: request.requestId,
                        installationId: request.installationId!,
                    });
                    issued.push(verifyProviderInvocationToken(result.token, secret));
                    return { token: result.token };
                },
                sendPinned: async (request) => {
                    requests.push(request.url.href);
                    expect(
                        verifyProviderInvocationToken(request.headers.authorization!.slice(7), secret),
                    ).toMatchObject({
                        contractId: "ulvia/catalog",
                        contractVersion: "1.0.0",
                        capabilityId: "item.list",
                    });
                    return Response.json({ items: ["one"] });
                },
            }),
        }),
    });
    const invoke = () =>
        gateway.invoke({
            siteId: "site-a",
            contractId: "ulvia/catalog",
            capabilityId: "item.list",
            input: {},
            actor: { kind: "provider", installationId: "source", credentialFingerprint: "f".repeat(64) },
        });
    expect(await invoke()).toMatchObject({ kind: "success", output: { items: ["one"] } });
    expect(issued).toEqual([
        expect.objectContaining({
            contractId: "ulvia/catalog",
            contractVersion: "1.0.0",
            connectionId: "install-a",
            sourceInstallationId: "source",
        }),
    ]);
    expect(provenance).toHaveLength(2);
    for (const target of provenance) {
        expect(target).toMatchObject({
            contractId: "ulvia/catalog",
            version: "1.0.0",
            capabilityId: "item.list",
            targetInstallationId: "install-a",
            sourceCredentialFingerprint: "f".repeat(64),
        });
    }
    grants.denied.push({ contractId: "ulvia/catalog.sql", capabilityId: "item.list" });
    await expect(invoke()).rejects.toMatchObject({ code: "transport_failure" });
    expect(requests).toHaveLength(1);
    grants.denied.length = 0;
    await expect(
        issuer({
            requestId: crypto.randomUUID(),
            installationId: "install-a",
            contractId: "ulvia/catalog",
            contractVersion: "2.0.0",
            capabilityId: "item.list",
        }),
    ).rejects.toMatchObject({ code: "route_not_found" });
});

test("only source-authenticated synchronous workspace transitions get the long internal response budget", async () => {
    const f = await gatewayRoute();
    for (const id of [
        "workspaces.create",
        "workspaces.resume",
        "workspaces.suspend",
        "workspaces.recover",
        "workspaces.delete",
    ]) {
        const request = {
            release: { ...f.requestedRelease.admission.release, contractId: "ulvia/sandbox" },
            capability: {
                ...f.requestedRelease.admission.release.capabilities[0]!,
                id,
                behavior: {
                    effect: "command" as const,
                    execution: "sync" as const,
                    idempotency: "keyed" as const,
                    sensitive: true,
                },
            },
            sourceInstallationId: "source",
            sourceCredentialFingerprint: "a".repeat(64),
        };
        expect(providerResponseTimeout(request)).toBe(360_000);
        expect(providerResponseTimeout({ ...request, sourceInstallationId: undefined })).toBe(15_000);
        expect(providerResponseTimeout({ ...request, sourceCredentialFingerprint: undefined })).toBe(15_000);
        expect(
            providerResponseTimeout({ ...request, release: { ...request.release, contractId: "other/sandbox" } }),
        ).toBe(15_000);
        expect(
            providerResponseTimeout({
                ...request,
                capability: { ...request.capability, behavior: { ...request.capability.behavior, effect: "query" } },
            }),
        ).toBe(15_000);
        expect(
            providerResponseTimeout({
                ...request,
                capability: { ...request.capability, behavior: { ...request.capability.behavior, execution: "async" } },
            }),
        ).toBe(15_000);
        for (const capability of ["workspaces.get", "workspaces.executions.start", "workspaces.executions.get"]) {
            expect(providerResponseTimeout({ ...request, capability: { ...request.capability, id: capability } })).toBe(
                15_000,
            );
        }
    }
});
