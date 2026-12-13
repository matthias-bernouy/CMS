import { installationsFeature } from "@bernouy/repository/features/installations";
import { mountInstallations } from "../installations/mount";
import { compileProviderRoutes } from "../../../src/transport/aggregate/routes";
import { ProviderClientError } from "@bernouy/cms-gateway/provider";
import { createConnectedProviderLogger } from "@bernouy/ulvia-provider/sdk/node";
import type { ContractRelease } from "@bernouy/ulvia-sources/language";
import { expect, test } from "bun:test";
import { DefaultProviderCapabilityDispatcher } from "@bernouy/ulvia-provider";
import { loadOfficialFeatures } from "@bernouy/ulvia-provider/capabilities";

const context = {
    requestId: crypto.randomUUID(),
    siteId: "site-a",
    providerId: "ulvia/provider-a",
    contractVersion: installationsFeature.version,
};

test("Provider actors cannot approve installations or look up other Providers' credentials", async () => {
    const dispatcher = new DefaultProviderCapabilityDispatcher();
    let called = false;
    await mountInstallations(
        dispatcher,
        {
            gateway: {
                providers: {
                    authenticate: async () => {
                        called = true;
                        return "other";
                    },
                    authorize: async () => {
                        called = true;
                        return true;
                    },
                },
            } as never,
            management: {
                administration: {
                    approve: async () => {
                        called = true;
                        return {};
                    },
                },
            } as never,
        },
        { context },
    );
    for (const authority of [{}, { sourceInstallationId: "caller" }, { systemServiceId: "cms-edge" }]) {
        await expect(
            dispatcher.invoke(
                "ulvia/cms.installations",
                "approve-provider-connection",
                { ticket: "ticket" },
                { ...context, ...authority },
            ),
        ).rejects.toMatchObject({ code: "FORBIDDEN" });
        await expect(
            dispatcher.invoke(
                "ulvia/cms.installations",
                "gateway.provider.resolve",
                { token: "a".repeat(64) },
                { ...context, ...authority },
            ),
        ).rejects.toMatchObject({ code: "FORBIDDEN" });
    }
    expect(called).toBe(false);
});

test("an approval ticket owned by another administrator is a permanent authorization refusal", async () => {
    const dispatcher = new DefaultProviderCapabilityDispatcher();
    await mountInstallations(
        dispatcher,
        {
            management: {
                administration: {
                    approve: async () => {
                        throw Object.assign(new Error("Not this administrator"), { status: 403 });
                    },
                },
            } as never,
        },
        { context },
    );
    await expect(
        dispatcher.invoke(
            "ulvia/cms.installations",
            "approve-provider-connection",
            { ticket: "ticket" },
            { ...context, subjectId: "admin-b" },
        ),
    ).rejects.toMatchObject({ code: "FORBIDDEN", status: 403 });
});

test("the connected logger drops permanent Gateway failures and retries an uncertain idempotent append", async () => {
    for (const code of ["invalid_input", "outcome_unknown"]) {
        let attempts = 0;
        const diagnostics = createConnectedProviderLogger({
            client: {
                invoke: async () => {
                    attempts++;
                    throw new ProviderClientError(code, false, 409);
                },
            },
            contract: { contractId: "ulvia/cms.observability" } as ContractRelease,
            service: "test",
            fallback: () => undefined,
        });
        diagnostics.logger.info("test.failed");
        await diagnostics.collector.flush();
        expect(diagnostics.collector.stats().queued).toBe(code === "invalid_input" ? 0 : 1);
        await diagnostics.collector.flush();
        expect(attempts).toBe(1);
        await diagnostics.collector.close(1);
    }
});

test("the official Provider accepts the generated connection binding and rejects unrelated namespaces", async () => {
    const build = await loadOfficialFeatures();
    const resolved = structuredClone(
        build.implementedContracts.find(({ release }) => release.contractId === "ulvia/provider.connections")!,
    );
    const routes = compileProviderRoutes([resolved]);
    expect(routes).toHaveLength(1);
    expect(routes[0]!.capability.id).toBe("connections.configure");
    expect(routes[0]!.capability.binding.path).toBe("/provider/connections");
    (resolved.release as { contractId: string }).contractId = "unrelated.provider.contract";
    expect(() => compileProviderRoutes([resolved])).toThrow("only accepts");
});

test("Providers cannot use internal Gateway control capabilities to escape their requires", async () => {
    const dispatcher = new DefaultProviderCapabilityDispatcher();
    await mountInstallations(dispatcher, { gateway: {} as never }, { context });
    for (const capability of [
        "gateway.route.get",
        "gateway.identity.resolve",
        "gateway.audit.append",
        "gateway.invocation.issue",
        "gateway.dispatch.prepare",
        "gateway.provider.prepare",
        "gateway.provider.resolve",
        "gateway.provider.authorize",
        "gateway.delegation.issue",
        "gateway.delegation.check",
        "gateway.delegation.close",
    ]) {
        for (const actor of [{ sourceInstallationId: "source-a" }, { subjectId: "admin-a" }, {}]) {
            await expect(
                dispatcher.invoke("ulvia/cms.installations", capability, {}, { ...context, ...actor }),
            ).rejects.toMatchObject({ code: "FORBIDDEN", status: 403 });
        }
    }
});
