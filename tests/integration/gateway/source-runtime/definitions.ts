import { capabilitiesFor, defineSource, implementSource, z, contractString } from "@bernouy/ulvia-sdk";
import { compileSource } from "@bernouy/ulvia-sdk/build";
import { notesSource } from "../../../../packages/platform/sdk/tests/sources/support";

export const runtimeScope = { instanceId: "cms:source-runtime", siteId: "default" };
export const runtimeClock = () => "2026-12-13T10:00:00.000Z";
export type BrowserState = { enabled: boolean; administrator: boolean; revision: number };

export async function nativeRuntimeDefinitions(origin: string) {
    const define = capabilitiesFor<{ browser: BrowserState }>();
    const access = defineSource({
        sourceId: "ulvia/cms.access",
        publisherId: "ulvia",
        name: "Test Access",
        version: "1.0.0",
        publishedAt: "2026-12-11T00:00:00Z",
        requires: [],
        connection: {
            buildVersionRange: "^1.0.0",
            configuration: z.strictObject({}),
            credentialSlots: [],
            endpoint: { allowedOrigins: [origin], defaultOrigin: origin },
        },
        capabilities: [
            define({
                id: "inspect-actor",
                access: "admin",
                behavior: { effect: "query", execution: "sync", sensitive: true },
                input: z.strictObject({ subjectId: contractString({ maxLength: 256 }) }),
                output: z.strictObject({
                    state: contractString({ enum: ["anonymous", "authenticated"], maxLength: 13 }),
                    subjectId: contractString({ maxLength: 256 }).optional(),
                    administrator: z.boolean().optional(),
                    authorizationRevision: z.int().min(0).max(Number.MAX_SAFE_INTEGER).optional(),
                }),
                errors: {},
                bindings: [
                    {
                        id: "http",
                        transport: "http",
                        method: "QUERY",
                        path: "/inspect-actor",
                        input: { body: true },
                        response: { successStatuses: [200], contentTypes: ["application/json"], errorStatuses: {} },
                    },
                ],
                execute: ({ input, services, context }) => {
                    if (
                        context.sourceInvocation?.actor.kind !== "system" ||
                        context.sourceInvocation.actor.serviceId !== "cms-gateway"
                    ) {
                        throw new Error("Test Access requires its restricted system caller");
                    }
                    return services.browser.enabled && input.subjectId === "cms-user"
                        ? {
                              state: "authenticated",
                              subjectId: input.subjectId,
                              administrator: services.browser.administrator,
                              authorizationRevision: services.browser.revision,
                          }
                        : { state: "anonymous" };
                },
            }),
        ],
    });
    const caller = {
        ...notesSource(origin),
        sourceId: "example/caller",
        requires: [{ sourceId: "example/notes", capabilityId: "notes.write", versionRange: "^1.0.0", optional: false }],
    };
    return [
        await compileSource(implementSource(access)),
        await compileSource(implementSource(notesSource(origin))),
        await compileSource(implementSource(caller), [notesSource(origin)]),
    ] as const;
}
