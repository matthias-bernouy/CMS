import { defineSource, defineCapability, z } from "@bernouy/ulvia-sdk";
import { compileSourceDescriptions } from "@bernouy/ulvia-sdk/build";
import type { SourceRequirement } from "@bernouy/ulvia-sources";

export async function sourceFixture(
    id = "example/notes",
    options: { requires?: readonly SourceRequirement[]; origin?: string; version?: string } = {},
) {
    const source = defineSource({
        sourceId: id,
        publisherId: id.split("/")[0]!,
        name: "Notes",
        version: options.version ?? "1.0.0",
        publishedAt: "2026-12-11T00:00:00Z",
        requires: options.requires ?? [],
        documents: { "overview.md": "# Notes\n\nRead the available notes.\n" },
        connection: {
            buildVersionRange: ">=1.0.0 <2.0.0",
            configuration: z.strictObject({}),
            credentialSlots: [],
            endpoint: { allowedOrigins: [options.origin ?? "https://notes.example.com"] },
        },
        capabilities: [
            defineCapability({
                id: "notes.available",
                access: "public",
                behavior: { effect: "query", execution: "sync", sensitive: false },
                input: z.strictObject({}),
                output: z.boolean(),
                errors: {},
                bindings: [
                    {
                        id: "http",
                        transport: "http",
                        method: "GET",
                        path: "/available",
                        response: { successStatuses: [200], contentTypes: ["application/json"], errorStatuses: {} },
                    },
                ],
            }),
        ],
    });
    return (await compileSourceDescriptions([source]))[0]!;
}
