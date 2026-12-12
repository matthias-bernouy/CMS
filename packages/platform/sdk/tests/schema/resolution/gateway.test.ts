import { sourceRuntimeFixture } from "../../sources/runtime/fixture";
import { sourceAuthorization } from "../../sources/runtime/network";
import { defineSource, implementSource } from "@bernouy/ulvia-sdk";
import { compileSource } from "@bernouy/ulvia-sdk/build";
import { createSource } from "@bernouy/ulvia-sdk/runtime";
import { sourceRouteBuild } from "../../sources/runtime/route";
import { expect, test } from "bun:test";
import { compileProvider } from "@bernouy/ulvia-sdk/build";
import type { ProviderRuntimeOptions } from "../../../src/interfaces/runtime";
import { createProvider } from "@bernouy/ulvia-sdk/runtime";
import { CapabilityGateway } from "@bernouy/cms-gateway";
import { HttpGatewayTransport } from "@bernouy/cms-gateway/http";
import { NodeGatewayHttpNetwork } from "@bernouy/cms-gateway/http/node";
import { verifyProviderInvocationToken } from "@bernouy/cms-gateway/protocol";
import { observedRoute } from "../../provider/support/route";
import { SECRET, SITE, INSTANCE } from "../../provider/support/network";
import { dynamicFixture, value } from "./fixture";

for (const mode of ["provider", "source"] as const) {
    test(`${mode}: signed Gateway calls resolve input-dependent DTOs and refuse before the business call`, async () => {
        const f = dynamicFixture();
        let receive: ((request: Request) => Promise<Response>) | undefined;
        const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: (request) => receive!(request) });
        try {
            const origin = `http://127.0.0.1:${server.port}`;
            const source =
                mode === "source"
                    ? await compileSource(
                          implementSource(
                              defineSource({
                                  sourceId: f.feature.contractId,
                                  publisherId: f.feature.publisherId,
                                  name: f.feature.name,
                                  version: f.feature.version,
                                  publishedAt: f.provider.provenance.publishedAt,
                                  capabilities: f.feature.capabilities,
                                  requires: [],
                                  connection: {
                                      buildVersionRange: f.provider.buildVersionRange,
                                      configuration: f.provider.configuration,
                                      credentialSlots: f.provider.credentialSlots,
                                      endpoint: { defaultOrigin: origin, allowedOrigins: [origin] },
                                  },
                              }),
                          ),
                      )
                    : undefined;
            const build = source
                ? await sourceRouteBuild(source)
                : await compileProvider({
                      ...f.provider,
                      endpoint: { defaultOrigin: origin, allowedOrigins: [origin] },
                  });
            const options: ProviderRuntimeOptions = {
                scope: { siteId: SITE, instanceId: INSTANCE },
                schemaVersions: f.versions,
                authenticate: async (request) => ({
                    siteId: SITE,
                    providerId: build.manifest.manifest.providerId,
                    claims: verifyProviderInvocationToken(request.headers.get("authorization")!.slice(7), SECRET),
                }),
                authorize: async () => true,
            };
            const native = source
                ? await sourceRuntimeFixture(source, SECRET, { siteId: SITE, instanceId: INSTANCE })
                : undefined;
            let denyNativeResolver = false;
            const internalRoots: string[] = [];
            receive =
                source && native
                    ? (
                          await createSource(
                              source,
                              {},
                              {
                                  ...native.options,
                                  schemaVersions: f.nativeVersions,
                                  authorize: async (target) => {
                                      if (target.internalResolver) {
                                          internalRoots.push(target.claims.capabilityId);
                                          expect(target.capability.schemaResolver).toBeDefined();
                                          expect(target.owner.sourceId).toBe(source.source.release.sourceId);
                                      }
                                      return !(denyNativeResolver && target.internalResolver);
                                  },
                              },
                          )
                      ).fetch
                    : createProvider(build, {}, options).fetch;
            const route = observedRoute(build, origin, SITE, INSTANCE, f.feature.contractId);
            let transports = 0;
            let denyResolver = false;
            const gateway = new CapabilityGateway({
                schemaVersions: {
                    seal: ({ target, descriptor }) =>
                        f.versions.seal(
                            {
                                siteId: SITE,
                                providerId: build.manifest.manifest.providerId,
                                instanceId: target.instanceId,
                                installationId: target.installationId,
                                contractId: target.contractId,
                                resolverId: target.capabilityId,
                            },
                            descriptor,
                        ),
                },
                routes: { resolve: async () => route, isCurrent: async () => true },
                authorize: async (_actor, capability) => !(denyResolver && capability.schemaResolver),
                transport: new HttpGatewayTransport({
                    network: new NodeGatewayHttpNetwork({
                        ...(native
                            ? {
                                  authorize: async (request) => {
                                      transports++;
                                      return sourceAuthorization(native, SECRET, { kind: "anonymous" })(request);
                                  },
                              }
                            : {
                                  resolveToken: async () => {
                                      transports++;
                                      return SECRET;
                                  },
                              }),
                    }),
                }),
            });
            const invoke = (input: unknown) =>
                gateway.invoke({
                    siteId: SITE,
                    contractId: f.feature.contractId,
                    capabilityId: "read",
                    input,
                    actor: { kind: "anonymous" },
                });
            expect(await invoke(value)).toMatchObject({ kind: "success", output: { echo: value.payload } });
            expect(transports).toBe(3);
            expect(f.state.resolutions).toBe(4);
            expect(f.state.calls).toBe(1);
            if (source) {
                expect(internalRoots).toEqual(["read", "read"]);
                denyNativeResolver = true;
                await expect(invoke(value)).rejects.toBeInstanceOf(Error);
                expect(internalRoots).toHaveLength(3);
                expect(f.state.calls).toBe(1);
                denyNativeResolver = false;
            }
            await expect(invoke({ ...value, payload: { email: 42 } })).rejects.toHaveProperty("code", "invalid_input");
            expect(f.state.calls).toBe(1);
            const before = transports;
            denyResolver = true;
            await expect(invoke(value)).rejects.toHaveProperty("code", "not_authorized");
            expect(transports).toBe(before);
            expect(f.state.calls).toBe(1);
            denyResolver = false;
            f.state.changed = true;
            await expect(invoke(value)).rejects.toHaveProperty("code", "SCHEMA_VERSION_CONFLICT");
            expect(f.state.calls).toBe(1);
        } finally {
            await server.stop(true);
        }
    });
}
