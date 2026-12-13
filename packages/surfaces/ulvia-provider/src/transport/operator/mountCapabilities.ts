import { AGENT_OPERATOR_CONTRACT } from "@bernouy/agents/diagnostics/operator";
import { randomUUID } from "node:crypto";
import type { Runner } from "@bernouy/http-runner";
import { NOOP_LOGGER } from "@bernouy/logging";
import { assertProviderConnectionToken } from "@bernouy/ulvia-sources/execution/installations";
import {
    CLUSTER_LOGS_CONTRACT_ID,
    CLUSTER_LOGS_SITE_ID,
    CLUSTER_LOGS_INSTANCE_ID,
    CLUSTER_OPERATOR_SERVICE,
} from "@bernouy/observability/cluster/feature";
import type { UlviaProviderInstanceRuntime, UlviaProviderInstanceLease } from "../aggregate/UlviaProvider";
import { compileProviderRoutes } from "../aggregate/routes";
import { createProviderContractRelay } from "../aggregate/relay";
import { operatorAuthorized, operatorTokenMatches } from "./authentication";

/** Operator authentication constructs the complete scope; tenant credentials and headers grant nothing. */
export function mountOperatorCapabilities(
    runner: Runner,
    runtime: UlviaProviderInstanceRuntime,
    token: string,
    agentToken?: string,
): (credential: string) => UlviaProviderInstanceLease | null {
    assertProviderConnectionToken(token);
    if (agentToken !== undefined) {
        assertProviderConnectionToken(agentToken);
        if (operatorTokenMatches(agentToken, token)) {
            throw new TypeError("Agent diagnostics require a separate credential");
        }
    }
    if (
        runtime.siteId !== CLUSTER_LOGS_SITE_ID ||
        runtime.report.instanceId !== CLUSTER_LOGS_INSTANCE_ID ||
        !runtime.contracts.length ||
        runtime.contracts.some(
            (item) => ![CLUSTER_LOGS_CONTRACT_ID, AGENT_OPERATOR_CONTRACT].includes(item.release.contractId),
        ) ||
        runtime.report.implementations.length !== runtime.contracts.length ||
        runtime.contracts.some((item) => !runtime.report.implementations.some((pin) => pin.digest === item.digest))
    ) {
        throw new TypeError("Operator runtime requires the exact isolated cluster logs contract");
    }
    const routes = compileProviderRoutes(runtime.contracts);
    if (
        routes.some(
            (route) =>
                route.capability.binding.method !== "QUERY" ||
                route.capability.behavior.effect !== "query" ||
                /[{}:]/u.test(route.capability.binding.path),
        )
    ) {
        throw new TypeError("Operator journal bindings must be static read-only queries");
    }
    runtime.dispatcher.seal(runtime.contracts);
    const relay = createProviderContractRelay(
        routes,
        runtime.dispatcher,
        { siteId: runtime.siteId, providerId: runtime.report.providerId },
        NOOP_LOGGER,
        runtime.authorizeInvocation,
    );
    let active = 0;
    for (const route of routes) {
        runner.addEndpoint("QUERY", route.capability.binding.path, async (request) => {
            const required = route.contractId === AGENT_OPERATOR_CONTRACT ? agentToken : token;
            if (!required || !operatorAuthorized(request, required)) {
                return new Response(null, {
                    status: 401,
                    headers: { "www-authenticate": "Bearer", "cache-control": "no-store" },
                });
            }
            if (active >= 4) {
                return new Response(null, {
                    status: 503,
                    headers: { "retry-after": "1", "cache-control": "no-store" },
                });
            }
            active++;
            try {
                const requestId = randomUUID();
                const headers = new Headers({ "x-ulvia-request-id": requestId });
                for (const name of ["content-type", "accept-language"]) {
                    const value = request.headers.get(name);
                    if (value) {
                        headers.set(name, value);
                    }
                }
                const scoped = new Request(request.url, {
                    method: request.method,
                    headers,
                    body: request.body,
                    signal: request.signal,
                });
                const issuedAt = Math.floor(Date.now() / 1000);
                const response =
                    (await relay(scoped, {
                        version: 1,
                        requestId,
                        instanceId: CLUSTER_LOGS_INSTANCE_ID,
                        contractId: route.contractId,
                        contractVersion: route.contractVersion,
                        capabilityId: route.capability.id,
                        systemServiceId: CLUSTER_OPERATOR_SERVICE,
                        issuedAt,
                        expiresAt: issuedAt + 30,
                    })) ?? new Response(null, { status: 404 });
                response.headers.set("cache-control", "no-store");
                return response;
            } finally {
                active--;
            }
        });
    }
    return (credential) => (operatorTokenMatches(credential, token) ? { resource: runtime, release() {} } : null);
}
