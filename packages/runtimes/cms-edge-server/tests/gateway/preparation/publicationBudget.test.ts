import { expect, test } from "bun:test";
import { responseTimeout } from "../../../src/runtime/gateway/dispatch/responseTimeout";
import { gatewayRoute } from "../../../../../../tests/integration/gateway/fixtures";
import type { GatewayActor } from "@bernouy/cms-gateway";

test("only a direct administrator's synchronous collection publication can wait for its durable build", async () => {
    const route = await gatewayRoute();
    const request = {
        release: { ...route.requestedRelease.admission.release, contractId: "ulvia/cms.authoring" },
        capability: {
            ...route.requestedRelease.admission.release.capabilities[0]!,
            id: "publish-collection",
            behavior: {
                effect: "command" as const,
                execution: "sync" as const,
                sensitive: true,
                idempotency: "natural" as const,
            },
        },
    };
    const administrator = { kind: "administrator", subjectId: "admin" } as const;
    expect(responseTimeout(request, administrator)).toBe(120_000);
    const actors: GatewayActor[] = [
        { kind: "anonymous" },
        { kind: "user", subjectId: "user" },
        { kind: "system", serviceId: "internal" },
        { kind: "provider", installationId: "other", credentialFingerprint: "fingerprint" },
    ];
    for (const actor of actors) {
        expect(responseTimeout(request, actor)).toBe(15_000);
    }
    expect(responseTimeout({ ...request, delegated: true }, administrator)).toBe(15_000);
    expect(
        responseTimeout({ ...request, release: { ...request.release, contractId: "other/authoring" } }, administrator),
    ).toBe(15_000);
    expect(
        responseTimeout({ ...request, capability: { ...request.capability, id: "publish-contract" } }, administrator),
    ).toBe(15_000);
    expect(
        responseTimeout(
            { ...request, capability: { ...request.capability, id: "publish-collection-operation" } },
            administrator,
        ),
    ).toBe(15_000);
    expect(
        responseTimeout(
            {
                ...request,
                capability: { ...request.capability, behavior: { ...request.capability.behavior, effect: "query" } },
            },
            administrator,
        ),
    ).toBe(15_000);
});

test("direct administrator workspace transitions can seal snapshots without widening other callers or commands", async () => {
    const route = await gatewayRoute();
    const administrator = { kind: "administrator", subjectId: "admin" } as const;
    for (const id of ["workspaces.suspend", "workspaces.delete", "workspaces.recover"]) {
        const request = {
            release: { ...route.requestedRelease.admission.release, contractId: "ulvia/agents" },
            capability: {
                ...route.requestedRelease.admission.release.capabilities[0]!,
                id,
                behavior: {
                    effect: "command" as const,
                    execution: "sync" as const,
                    sensitive: true,
                    idempotency: "keyed" as const,
                },
            },
        };
        expect(responseTimeout(request, administrator)).toBe(360_000);
        const others: GatewayActor[] = [
            { kind: "anonymous" },
            { kind: "user", subjectId: "user" },
            { kind: "system", serviceId: "system" },
            { kind: "provider", installationId: "provider", credentialFingerprint: "fingerprint" },
        ];
        for (const actor of others) {
            expect(responseTimeout(request, actor)).toBe(15_000);
        }
        expect(responseTimeout({ ...request, delegated: true }, administrator)).toBe(15_000);
        expect(
            responseTimeout({ ...request, release: { ...request.release, contractId: "other/agents" } }, administrator),
        ).toBe(15_000);
        expect(
            responseTimeout(
                {
                    ...request,
                    capability: {
                        ...request.capability,
                        behavior: { ...request.capability.behavior, effect: "query" },
                    },
                },
                administrator,
            ),
        ).toBe(15_000);
        expect(
            responseTimeout(
                {
                    ...request,
                    capability: {
                        ...request.capability,
                        behavior: { ...request.capability.behavior, execution: "async" },
                    },
                },
                administrator,
            ),
        ).toBe(15_000);
        for (const capability of ["workspaces.get", "runs.start", "workspaces.create"]) {
            expect(
                responseTimeout({ ...request, capability: { ...request.capability, id: capability } }, administrator),
            ).toBe(15_000);
        }
    }
});
