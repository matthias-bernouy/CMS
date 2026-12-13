import { expect } from "bun:test";
import { SourceCapabilityGateway } from "@bernouy/cms-gateway/source";
import type { SourceSchemaVersions } from "@bernouy/cms-gateway/source";
import type { SourceScope } from "@bernouy/ulvia-sources/runtime";
import { SourceHttpTransport } from "@bernouy/cms-gateway/source/http";
import { NodeSourceHttpNetwork } from "@bernouy/cms-gateway/source/node";
import { signSourceInvocationToken, verifySourceInvocationToken } from "@bernouy/cms-gateway/source/protocol";
import { defineSource, implementSource } from "@bernouy/ulvia-sdk";
import { compileSource } from "@bernouy/ulvia-sdk/build";
import { createSource } from "@bernouy/ulvia-sdk/runtime";
import { SchemaResolutionError } from "@bernouy/ulvia-sources/language/resolution";
import { dynamicFixture, value } from "../../../../../packages/platform/sdk/tests/schema/resolution/fixture";
import { nativeExecutionState } from "../state";
import { SECRET } from "../fixture";

export async function nativeSchemaJourney(
    ports?: (scope: SourceScope) => { gateway: SourceSchemaVersions; receiver: SourceSchemaVersions },
) {
    let receive = async (_request: Request): Promise<Response> => new Response(null, { status: 503 });
    const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: (request) => receive(request) });
    try {
        const origin = `http://127.0.0.1:${server.port}`;
        const f = dynamicFixture();
        const build = await compileSource(
            implementSource(
                defineSource({
                    sourceId: f.feature.contractId,
                    publisherId: f.feature.publisherId,
                    name: f.feature.name,
                    version: f.feature.version,
                    publishedAt: "2026-12-11T00:00:00Z",
                    capabilities: f.feature.capabilities,
                    requires: [],
                    connection: {
                        buildVersionRange: ">=1.0.0 <2.0.0",
                        configuration: f.provider.configuration,
                        credentialSlots: [],
                        endpoint: { allowedOrigins: [origin], defaultOrigin: origin },
                    },
                }),
            ),
        );
        const state = await nativeExecutionState(build.source, origin);
        const seals = new Map<string, string>();
        let sealCount = 0;
        let denyResolver = false;
        let receiverSeal = true;
        const { row, scope, installations, nowSeconds, route } = state;
        const durable = ports?.(scope);
        receive = (
            await createSource(
                build,
                {},
                {
                    scope: {
                        ...scope,
                        authorityId: row.installation.authorityId,
                        accountId: row.installation.accountId,
                        runtimeInstanceId: row.installation.runtimeInstanceId,
                    },
                    installations,
                    nowSeconds,
                    schemaVersions: {
                        seal: async (value) => {
                            expect(value.target.installationId).toBe(row.installation.id);
                            expect(value.target.authorityId).toBe(row.installation.authorityId);
                            if (receiverSeal) {
                                await (durable?.receiver ?? f.nativeVersions).seal(value);
                            }
                        },
                    },
                    authenticate: async (request) =>
                        verifySourceInvocationToken(
                            request.headers.get("authorization")!.slice(7),
                            SECRET,
                            nowSeconds(),
                        ),
                    authorize: async () => true,
                },
            )
        ).fetch;
        const gateway = new SourceCapabilityGateway({
            scope,
            routes: state.resolver,
            authorize: async (_actor, capability) => !(denyResolver && capability.schemaResolver),
            schemaVersions: {
                seal: async (value) => {
                    expect(value).toMatchObject({
                        ...scope,
                        target: {
                            source: state.pin,
                            requested: state.pin,
                            capabilityId: f.resolver.id,
                            owner: state.pin,
                            runtimeInstanceId: "runtime:separate-audience",
                        },
                    });
                    const key = `${value.instanceId}\0${value.siteId}\0${value.target.authorityId}\0${value.target.installationId}\0${value.target.owner.sourceId}\0${value.target.capabilityId}\0${value.descriptor.resourceId}\0${value.descriptor.version}`;
                    if (durable) {
                        await durable.gateway.seal(value);
                    } else {
                        const prior = seals.get(key);
                        if (prior && prior !== value.descriptor.digest) {
                            throw new SchemaResolutionError("SCHEMA_VERSION_CONFLICT");
                        }
                        seals.set(key, value.descriptor.digest);
                    }
                    sealCount++;
                },
            },
            transport: new SourceHttpTransport({
                nowSeconds,
                network: new NodeSourceHttpNetwork({
                    nowSeconds,
                    authorize: async (request) => {
                        if (!(await state.resolver.isCurrent(route))) {
                            throw new Error("Source changed");
                        }
                        return { token: signSourceInvocationToken(SECRET, request.claims) };
                    },
                }),
            }),
        });
        const invocation = {
            ...scope,
            sourceId: state.pin.sourceId,
            capabilityId: "read",
            actor: { kind: "anonymous" as const },
            input: value,
        };
        expect(await gateway.invoke(invocation)).toMatchObject({ kind: "success", output: { echo: value.payload } });
        expect(f.state.calls).toBe(1);
        expect(sealCount).toBeGreaterThanOrEqual(2);
        await expect(gateway.invoke({ ...invocation, input: { ...value, payload: { email: 3 } } })).rejects.toThrow();
        expect(f.state.calls).toBe(1);
        denyResolver = true;
        await expect(gateway.invoke(invocation)).rejects.toThrow();
        expect(f.state.calls).toBe(1);
        denyResolver = false;
        f.state.changed = true;
        await expect(gateway.invoke(invocation)).rejects.toHaveProperty("code", "SCHEMA_VERSION_CONFLICT");
        expect(f.state.calls).toBe(1);
        receiverSeal = false;
        await expect(gateway.invoke(invocation)).rejects.toHaveProperty("code", "SCHEMA_VERSION_CONFLICT");
        expect(f.state.calls).toBe(1);
    } finally {
        await server.stop(true);
    }
}
