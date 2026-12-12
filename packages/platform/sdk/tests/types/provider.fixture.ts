import { implementSource, defineSource, capabilitiesFor } from "@bernouy/ulvia-sdk";
import { compileSource, createSourceArtifact } from "@bernouy/ulvia-sdk/build";
import { createSource, loadSource } from "@bernouy/ulvia-sdk/runtime";
import { notesSource } from "../sources/support";
import {
    contractBinary,
    defineFeature,
    defineCapability,
    implementContract,
    capabilityError,
    z,
} from "@bernouy/ulvia-sdk";
import { compileProvider } from "@bernouy/ulvia-sdk/build";
import { createProvider } from "@bernouy/ulvia-sdk/runtime";
import { notesFeature, readNote } from "../../examples/notes";
import { notesProviderDefinition } from "../../examples/provider";
// @ts-expect-error Every effective capability requires a handler factory.
implementContract(notesFeature, {});
implementContract(notesFeature, {
    // @ts-expect-error The operation's result schema determines the handler output.
    "notes.read": (_dependencies: {}) => (input) => ({ id: input.id, text: 42 }),
});
implementContract(notesFeature, {
    // @ts-expect-error A handler cannot substitute an incompatible input schema.
    "notes.read": (_dependencies: {}) => (input: { id: number }) => ({ id: String(input.id), text: "Wrong" }),
});
capabilityError(readNote, "NOT_FOUND", { message: "Missing" });
// @ts-expect-error Error codes come from this operation's declaration.
capabilityError(readNote, "UNKNOWN", { message: "Missing" });
// @ts-expect-error The declared error requires its typed payload.
capabilityError(readNote, "NOT_FOUND");
// @ts-expect-error The declared error payload has a string message.
capabilityError(readNote, "NOT_FOUND", { message: 42 });
const upload = defineFeature({
    contractId: "example/upload",
    name: "Upload",
    publisherId: "example",
    version: "1.0.0",
    capabilities: [
        defineCapability({
            input: z.strictObject({ payload: contractBinary({ maxBytes: 4 }) }),
            output: z.null(),
            errors: {},
            access: "admin",
            behavior: { effect: "command", execution: "sync", sensitive: true, idempotency: "natural" },
            bindings: [],
            id: "upload",
        }),
    ],
});
implementContract(upload, {
    upload: (_dependencies: {}) => (input, context) => {
        void context.binaryBody.stream;
        // @ts-expect-error Streamed bytes are supplied in context, not a fabricated Uint8Array in JSON input.
        void input.payload;
        return null;
    },
});
const child = defineFeature({
    ...notesFeature,
    contractId: "example/special",
    extends: notesFeature,
    capabilities: [
        defineCapability({
            input: z.strictObject({}),
            output: z.boolean(),
            errors: {},
            access: "public",
            behavior: { effect: "query", execution: "sync", sensitive: false },
            bindings: [],
            id: "status",
        }),
    ],
});
// @ts-expect-error Specialized contracts also require their inherited handlers.
implementContract(child, { status: (_dependencies: {}) => () => true });
implementContract(child, {
    "notes.read": (_dependencies: {}) => (input) => ({ id: input.id, text: "Inherited" }),
    status: (_dependencies: {}) => () => true,
});
async function runtimeDependencyTypes(): Promise<void> {
    const build = await compileProvider(notesProviderDefinition("http://127.0.0.1:5103"));
    createProvider(
        build,
        // @ts-expect-error Compiled Provider dependencies remain typed at runtime construction.
        {},
        {
            scope: { siteId: "site", instanceId: "instance" },
            authenticate: async () => null,
            authorize: async () => true,
        },
    );
}
void runtimeDependencyTypes;

async function sourceDependencyTypes(): Promise<void> {
    const source = notesSource("https://notes.example.com");
    const build = await compileSource(implementSource(source));
    createSource(
        build,
        { notes: { read: () => "typed", write: (_value: string) => {} } },
        {
            scope: { siteId: "site", instanceId: "instance" },
            authenticate: async () => null,
            authorize: async () => true,
        },
    );
    // @ts-expect-error Source service factories must preserve inferred capability dependencies.
    implementSource(source, { services: (_dependencies: {}) => ({ notes: { read: () => 42, write: () => {} } }) });
    createSource(
        build,
        // @ts-expect-error Compiled Source dependencies remain typed at runtime construction.
        {},
        {
            scope: { siteId: "site", instanceId: "instance" },
            authenticate: async () => null,
            authorize: async () => true,
        },
    );
    const loaded = await loadSource(implementSource(source), await createSourceArtifact(build));
    createSource(
        loaded,
        // @ts-expect-error Runtime artifact loading preserves the Source's inferred service ports.
        {},
        {
            scope: { siteId: "site", instanceId: "instance" },
            authenticate: async () => null,
            authorize: async () => true,
        },
    );
}
void sourceDependencyTypes;

const parentSource = notesSource();
const incompatibleSourceCapability = capabilitiesFor<{ notes: number }>()({
    id: "notes.status",
    access: "public",
    behavior: { effect: "query", execution: "sync", sensitive: false },
    bindings: [],
    input: z.strictObject({}),
    output: z.boolean(),
    errors: {},
    execute: ({ services }) => services.notes > 0,
});
const incompatibleSource = {
    ...parentSource,
    sourceId: "example/incompatible",
    extends: parentSource,
    capabilities: [incompatibleSourceCapability],
};
// @ts-expect-error Source inheritance cannot redefine an inherited service port incompatibly.
defineSource(incompatibleSource);
defineSource({
    ...parentSource,
    sourceId: "example/compatible",
    extends: parentSource,
    capabilities: [],
});
