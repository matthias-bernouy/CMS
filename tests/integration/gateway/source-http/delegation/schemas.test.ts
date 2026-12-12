import { expect, test } from "bun:test";
import { SourceCapabilityGateway } from "@bernouy/cms-gateway/source";
import type { SourceGatewayDispatch } from "@bernouy/cms-gateway/source";
import { SourceDelegationAuthority, InMemorySourceDelegationStore } from "@bernouy/cms-gateway/source/delegation";
import { admitSourceRelease } from "@bernouy/ulvia-sources";
import { defineSource, implementSource, schemaDescriptorWire } from "@bernouy/ulvia-sdk";
import { compileSource } from "@bernouy/ulvia-sdk/build";
import { dynamicFixture, value } from "../../../../../packages/platform/sdk/tests/schema/resolution/fixture";
import { delegatedSourceBuild } from "./definitions";
import { nativeDelegationState } from "./state";

test("delegated schema calls retain the original Source caller and pass their own policy and quota checks", async () => {
    for (const allowResolver of [false, true]) {
        const definition = dynamicFixture();
        const initial = await delegatedSourceBuild("delegator", "https://delegator.example.com");
        const root = await admitSourceRelease(
            {
                ...initial.source.release,
                delegation: {
                    sources: ["read"],
                    allow: [
                        {
                            sourceId: "example/target",
                            capabilityId: "*",
                            effect: "query",
                            ...(allowResolver ? {} : { sensitive: false }),
                        },
                    ],
                },
            },
            { get: async () => null },
        );
        const target = await compileSource(
            implementSource(
                defineSource({
                    sourceId: "example/target",
                    publisherId: "example",
                    name: "Dynamic target",
                    version: "1.0.0",
                    publishedAt: initial.source.release.publishedAt,
                    requires: [],
                    capabilities: definition.feature.capabilities,
                    connection: {
                        buildVersionRange: ">=1.0.0 <2.0.0",
                        configuration: definition.provider.configuration,
                        credentialSlots: [],
                        endpoint: { allowedOrigins: ["https://target.example.com"] },
                    },
                }),
            ),
        );
        const f = await nativeDelegationState([
            { source: root, name: "delegator", origin: "https://delegator.example.com" },
            { source: target.source, name: "target", origin: "https://target.example.com" },
        ]);
        const actor = { kind: "administrator" as const, subjectId: "global-user", authorizationRevision: 3 };
        const fingerprint = `sha256:${"a".repeat(64)}`;
        const ledger = new InMemorySourceDelegationStore(f.scope);
        let consumed = 0;
        const authority = new SourceDelegationAuthority({
            scope: f.scope,
            routes: f.resolver,
            store: {
                create: ledger.create.bind(ledger),
                get: ledger.get.bind(ledger),
                close: ledger.close.bind(ledger),
                consume: async (...args) => {
                    consumed++;
                    return ledger.consume(...args);
                },
            },
            inspectActor: async () => actor,
            credentialFingerprint: async () => fingerprint,
            authorize: async () => true,
            now: () => f.nowMs,
        });
        let effects = 0;
        const nested: SourceGatewayDispatch[] = [];
        const gateway = new SourceCapabilityGateway({
            scope: f.scope,
            routes: f.resolver,
            delegations: authority,
            authorize: async () => true,
            identities: { getOrCreate: async () => "target-user-alias" },
            schemaVersions: definition.nativeVersions,
            now: () => f.now,
            transport: {
                sendForGateway: async (request) => {
                    await request.authorizeDispatch();
                    request.onDispatch();
                    if (request.route.requested.sourceId === "example/delegator") {
                        const result = await gateway.invoke({
                            ...f.scope,
                            sourceId: "example/target",
                            capabilityId: "read",
                            input: value,
                            actor: {
                                kind: "source",
                                source: request.route.installation.installation.approval.source,
                                installationId: request.route.selection.installationId,
                                credentialFingerprint: fingerprint,
                            },
                            delegationTicket: request.delegation!.ticket,
                        });
                        return { output: result.kind === "success" };
                    }
                    nested.push(request);
                    if (request.capabilityId === "forms.describe") {
                        return {
                            output: schemaDescriptorWire({
                                resourceId: "contact",
                                version: "1",
                                fields: [],
                                schema: {
                                    type: "object",
                                    properties: { email: { type: "string", maxLength: 64 } },
                                    required: ["email"],
                                },
                            }),
                        };
                    }
                    effects++;
                    return { output: { echo: value.payload } };
                },
            },
        });
        const invocation = { ...f.scope, sourceId: "example/delegator", capabilityId: "read", actor, input: {} };
        if (allowResolver) {
            expect(await gateway.invoke(invocation)).toMatchObject({ kind: "success", output: true });
            expect(effects).toBe(1);
            expect(consumed).toBe(3);
            expect(nested.map(({ capabilityId }) => capabilityId)).toEqual([
                "forms.describe",
                "read",
                "forms.describe",
            ]);
            expect(
                nested.every(
                    ({ actor, origin, delegation }) =>
                        actor.kind === "administrator" &&
                        origin?.source.sourceId === "example/delegator" &&
                        delegation === undefined,
                ),
            ).toBe(true);
        } else {
            await expect(gateway.invoke(invocation)).rejects.toHaveProperty("code", "not_authorized");
            expect(effects).toBe(0);
            expect(consumed).toBe(0);
            expect(nested).toHaveLength(0);
        }
    }
});
