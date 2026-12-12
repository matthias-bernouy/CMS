import { sourceHostname } from "@bernouy/ulvia-sources";
import type { SourceReleaseReader } from "@bernouy/ulvia-sources";

export const emptyReader: SourceReleaseReader = { get: async () => null };
export async function sourceFixture(sourceId = "example/notes") {
    return {
        kind: "source",
        protocol: "ulvia-source/v1",
        schemaDialect: "ulvia-schema/v1",
        sourceId,
        publisherId: sourceId.split("/")[0]!,
        hostname: await sourceHostname(sourceId),
        name: "Notes",
        version: "1.0.0",
        publishedAt: "2026-12-11T00:00:00Z",
        requires: [],
        capabilities: [
            {
                id: "notes.available",
                access: "public",
                behavior: { effect: "query", execution: "sync", sensitive: false },
                input: { type: "object", properties: {}, required: [] },
                output: { type: "boolean" },
                errors: [],
                bindings: [
                    {
                        id: "http",
                        transport: "http",
                        method: "GET",
                        path: "/available",
                        response: { successStatuses: [200], contentTypes: ["application/json"], errorStatuses: {} },
                    },
                ],
            },
        ],
        connection: {
            buildVersionRange: ">=1.0.0 <2.0.0",
            configuration: { type: "object", properties: {}, required: [] },
            credentialSlots: [],
            endpoint: { allowedOrigins: ["https://notes.example.com"] },
        },
    };
}
