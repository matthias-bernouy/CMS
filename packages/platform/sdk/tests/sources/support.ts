import { capabilitiesFor, defineSource, implementSource, contractString, z } from "@bernouy/ulvia-sdk";
import { compileSource } from "@bernouy/ulvia-sdk/build";

export function notesSource(origin = "https://notes.example.com") {
    const define = capabilitiesFor<{ notes: { read(): string; write(value: string): void } }>();
    return defineSource({
        sourceId: "example/notes",
        publisherId: "example",
        name: "Notes",
        version: "1.0.0",
        publishedAt: "2026-12-11T00:00:00Z",
        requires: [],
        connection: {
            buildVersionRange: ">=1.0.0 <2.0.0",
            configuration: z.strictObject({}),
            credentialSlots: [],
            endpoint: { allowedOrigins: [origin], defaultOrigin: origin },
        },
        capabilities: [
            define({
                id: "notes.read",
                access: "public",
                behavior: { effect: "query", execution: "sync", sensitive: false },
                input: z.strictObject({}),
                output: z.strictObject({ text: contractString({ maxLength: 32 }) }),
                errors: {},
                bindings: [
                    {
                        id: "http",
                        transport: "http",
                        method: "GET",
                        path: "/notes",
                        response: { successStatuses: [200], contentTypes: ["application/json"], errorStatuses: {} },
                    },
                ],
                execute: ({ services }) => ({ text: services.notes.read() }),
            }),
            define({
                id: "notes.write",
                access: "admin",
                behavior: { effect: "command", execution: "sync", sensitive: true, idempotency: "natural" },
                input: z.strictObject({ text: contractString({ maxLength: 32 }) }),
                output: z.boolean(),
                errors: {},
                bindings: [
                    {
                        id: "http",
                        transport: "http",
                        method: "POST",
                        path: "/notes",
                        input: { body: true },
                        response: { successStatuses: [200], contentTypes: ["application/json"], errorStatuses: {} },
                    },
                ],
                execute: ({ input, services }) => {
                    services.notes.write(input.text);
                    return true;
                },
            }),
        ],
    });
}

export async function compileNotes(origin?: string) {
    return compileSource(implementSource(notesSource(origin)));
}
