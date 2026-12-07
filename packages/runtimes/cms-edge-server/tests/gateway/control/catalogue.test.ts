import { expect, test } from "bun:test";
import { ControlClientCatalogue } from "../../../src/runtime/gateway/control/catalogue";
import type { GatewayInvocation } from "@bernouy/cms-gateway";
import { gatewayRoute } from "../../../../../../tests/integration/gateway/fixtures";

test("HTTP catalogue reauthorizes every listing and deduplicates selected contracts before resolution", async () => {
    const route = await gatewayRoute();
    const calls: GatewayInvocation[] = [];
    let denied = false;
    let reads = 0;
    const catalogue = new ControlClientCatalogue({
        invoke: async (invocation) => {
            calls.push(invocation);
            return denied
                ? {
                      kind: "declared-error" as const,
                      requestId: "catalogue",
                      errorCode: "not_authorized",
                      retryable: false,
                  }
                : {
                      kind: "success",
                      requestId: "catalogue",
                      output: { selections: [{ contractId: "ulvia/catalog" }, { contractId: "ulvia/catalog" }] },
                  };
        },
        resolveContract: async (input) => {
            expect(input).toEqual({ siteId: "site-a", contractId: "ulvia/catalog" });
            reads++;
            return route.requestedRelease.admission;
        },
    });
    const scope = {
        siteId: "site-a",
        actor: { kind: "administrator" as const, subjectId: "user-a", authorizationRevision: 2 },
    };
    expect(await catalogue.list(scope)).toHaveLength(1);
    expect(await catalogue.list(scope)).toHaveLength(1);
    expect(reads).toBe(2);
    expect(calls).toEqual(
        [0, 1].map(() => ({
            ...scope,
            contractId: "ulvia/cms.installations",
            capabilityId: "list-provider-installations",
            input: {},
        })),
    );
    denied = true;
    await expect(catalogue.list(scope)).rejects.toThrow("unavailable");
    expect(reads).toBe(2);
});

test("targeted description resolves one directly selected contract rather than the whole inventory", async () => {
    const route = await gatewayRoute();
    const resolved: string[] = [];
    const catalogue = new ControlClientCatalogue({
        invoke: async () => ({
            kind: "success",
            requestId: "catalogue",
            output: { selections: [{ contractId: "ulvia/catalog" }, { contractId: "example/unrelated" }] },
        }),
        resolveContract: async ({ contractId }) => {
            resolved.push(contractId);
            return route.requestedRelease.admission;
        },
    });
    await catalogue.list({ siteId: "site-a", actor: { kind: "administrator", subjectId: "owner" } }, "ulvia/catalog");
    expect(resolved).toEqual(["ulvia/catalog"]);
});
