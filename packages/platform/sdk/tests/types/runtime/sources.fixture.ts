import { implementSource, defineSource, capabilitiesFor } from "@bernouy/ulvia-sdk";
import { compileSource, createSourceArtifact } from "@bernouy/ulvia-sdk/build";
import type { SourceRuntimeOptions } from "@bernouy/ulvia-sdk/runtime";
import { createSource, loadSource } from "@bernouy/ulvia-sdk/runtime";
import { notesSource } from "../../sources/support";
import { z } from "@bernouy/ulvia-sdk";
import type { SchemaVersionStore } from "@bernouy/cms-gateway/provider/server";
const sourceOptions: SourceRuntimeOptions = {
    scope: {
        siteId: "site",
        instanceId: "instance",
        runtimeInstanceId: "runtime",
        accountId: "account",
        authorityId: "example/authority",
    },
    installations: { get: async () => null, authorityState: async () => [] },
    authenticate: async () => null,
    authorize: async () => true,
};
function sourceSchemaTypes(predecessorSchemaVersions: SchemaVersionStore) {
    const invalidSourceSchemaOptions: SourceRuntimeOptions = {
        ...sourceOptions,
        // @ts-expect-error Native Source seals require exact tenant/authority/Source scope, not the predecessor's private scope.
        schemaVersions: predecessorSchemaVersions,
    };
    void invalidSourceSchemaOptions;
}
void sourceSchemaTypes;
async function sourceDependencyTypes(): Promise<void> {
    const source = notesSource("https://notes.example.com");
    const build = await compileSource(implementSource(source));
    createSource(build, { notes: { read: () => "typed", write: (_value: string) => {} } }, sourceOptions);
    // @ts-expect-error Source service factories must preserve inferred capability dependencies.
    implementSource(source, { services: (_dependencies: {}) => ({ notes: { read: () => 42, write: () => {} } }) });
    createSource(
        build,
        // @ts-expect-error Compiled Source dependencies remain typed at runtime construction.
        {},
        sourceOptions,
    );
    const loaded = await loadSource(implementSource(source), await createSourceArtifact(build));
    createSource(
        loaded,
        // @ts-expect-error Runtime artifact loading preserves the Source's inferred service ports.
        {},
        sourceOptions,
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

const alternative = defineSource({
    ...parentSource,
    sourceId: "example/alternative",
    extends: parentSource,
    capabilities: [],
});
// @ts-expect-error Alternatives must implement every inherited capability.
implementSource(alternative, { handlers: {} });
implementSource(alternative, {
    handlers: {
        // @ts-expect-error Alternative output types come from the inherited Source description.
        "notes.read": (_dependencies: {}) => () => ({ text: 42 }),
        "notes.write": (_dependencies: {}) => () => true,
    },
});
const alternativeBinding = implementSource(alternative, {
    handlers: {
        "notes.read": (dependencies: { text: string }) => () => ({ text: dependencies.text }),
        "notes.write": (_dependencies: { text: string }) => (input) => typeof input.text === "string",
    },
});
async function alternativeServices() {
    const build = await loadSource(
        alternativeBinding,
        await createSourceArtifact(await compileSource(alternativeBinding)),
    );
    createSource(
        build,
        // @ts-expect-error Alternative dependencies survive compilation and artifact loading.
        {},
        sourceOptions,
    );
}
void alternativeServices;
