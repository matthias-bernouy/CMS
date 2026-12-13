import { expect, test } from "bun:test";
import { defineSource, capabilitiesFor, implementSource, z } from "@bernouy/ulvia-sdk";
import { compileSource } from "@bernouy/ulvia-sdk/build";
import { SOURCE_RUNTIME_REPORT_PATH } from "@bernouy/ulvia-sources/runtime";

test("Source binding admission rejects the technical report namespace for own and inherited APIs", async () => {
    const capability = capabilitiesFor<{}>()({
        id: "read",
        access: "public",
        behavior: { effect: "query", execution: "sync", sensitive: false },
        input: z.strictObject({}),
        output: z.boolean(),
        errors: {},
        execute: () => true,
        bindings: [
            {
                id: "http",
                transport: "http",
                method: "GET",
                path: SOURCE_RUNTIME_REPORT_PATH,
                input: {},
                response: { successStatuses: [200], contentTypes: ["application/json"], errorStatuses: {} },
            },
        ],
    });
    const parent = defineSource({
        sourceId: "example/technical-parent",
        publisherId: "example",
        name: "Technical parent",
        version: "1.0.0",
        publishedAt: "2026-12-13T00:00:00.000Z",
        requires: [],
        capabilities: [capability],
    });
    const connection = {
        buildVersionRange: "^1.0.0",
        configuration: z.strictObject({}),
        credentialSlots: [],
        endpoint: { allowedOrigins: ["https://source.example"] },
    };
    for (const inherited of [false, true]) {
        const source = inherited
            ? defineSource({
                  ...parent,
                  sourceId: "example/technical-child",
                  extends: parent,
                  capabilities: [],
                  connection,
              })
            : defineSource({ ...parent, sourceId: "example/technical-root", connection });
        await expect(
            compileSource(implementSource(source, { handlers: { read: (_dependencies: {}) => () => true } })),
        ).rejects.toThrow('invalid path segment ".ulvia"');
    }
});
