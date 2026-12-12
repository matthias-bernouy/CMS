import { capabilitiesFor, defineSource, implementSource, z } from "@bernouy/ulvia-sdk";
import { compileSource } from "@bernouy/ulvia-sdk/build";
import type { SourceInvocationClaims } from "@bernouy/cms-gateway/source/protocol";

export async function delegatedSourceBuild(name: "delegator" | "target", origin: string) {
    const define = capabilitiesFor<{ read(claims: SourceInvocationClaims): Promise<boolean> }>();
    return compileSource(
        implementSource(
            defineSource({
                sourceId: `example/${name}`,
                publisherId: "example",
                name,
                version: "1.0.0",
                publishedAt: new Date(Date.now() - 60_000).toISOString(),
                requires: [],
                connection: {
                    buildVersionRange: ">=1.0.0 <2.0.0",
                    configuration: z.strictObject({}),
                    credentialSlots: [],
                    endpoint: { allowedOrigins: [origin], defaultOrigin: origin },
                },
                ...(name === "delegator"
                    ? {
                          delegation: {
                              sources: ["read"],
                              allow: [{ sourceId: "example/target", capabilityId: "read", effect: "query" as const }],
                          },
                      }
                    : {}),
                capabilities: [
                    define({
                        id: "read",
                        access: "admin",
                        behavior: { effect: "query", execution: "sync", sensitive: false },
                        input: z.strictObject({}),
                        output: z.boolean(),
                        errors: {},
                        bindings: [
                            {
                                id: "http",
                                transport: "http",
                                method: "GET",
                                path: "/read",
                                response: {
                                    successStatuses: [200],
                                    contentTypes: ["application/json"],
                                    errorStatuses: {},
                                },
                            },
                        ],
                        execute: ({ context, services }) => services.read(context.sourceInvocation!),
                    }),
                ],
            }),
        ),
    );
}
