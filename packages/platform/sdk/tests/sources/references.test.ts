import { expect, test } from "bun:test";
import { defineSource, implementSource } from "@bernouy/ulvia-sdk";
import { compileSource, compileSourceDescriptions } from "@bernouy/ulvia-sdk/build";
import { notesSource } from "./support";

const required = {
    sourceId: "example/dependency",
    capabilityId: "notes.read",
    versionRange: "^1.0.0",
    optional: false,
};

test("borrowed default execution cannot erase parent policies while complete alternatives own their own policy", async () => {
    const parent = defineSource({
        ...notesSource(),
        requires: [required],
        delegation: {
            sources: ["notes.read"],
            allow: [{ sourceId: required.sourceId, capabilityId: "notes.read", effect: "query" }],
        },
    });
    const child = defineSource({
        ...parent,
        sourceId: "example/alternative",
        extends: parent,
        capabilities: [],
        requires: [],
        delegation: undefined,
    });
    expect(() => implementSource(child)).toThrow("dependency policy");
    expect(() => implementSource({ ...child, requires: [{ ...required, optional: true }] })).toThrow(
        "dependency policy",
    );
    expect(() => implementSource({ ...child, requires: [required] })).toThrow("delegation policy");
    const dependency = defineSource({ ...notesSource(), sourceId: required.sourceId });
    const inherited = await compileSource(
        implementSource({ ...child, requires: [required], delegation: parent.delegation }),
        [dependency],
    );
    expect(inherited.source.release.requires).toEqual([required]);
    const replaced = await compileSource(
        implementSource(child, {
            handlers: {
                "notes.read": (_dependencies: {}) => () => ({ text: "alternative" }),
                "notes.write": (_dependencies: {}) => () => true,
            },
        }),
    );
    expect(replaced.source.release.requires).toEqual([]);
});

test("Source compilation requires dependency witnesses before services execute", async () => {
    let projections = 0;
    const source = defineSource({ ...notesSource(), requires: [required] });
    const implementation = implementSource(source, {
        services: () => {
            projections++;
            return { notes: { read: () => "", write: () => {} } };
        },
    });
    await expect(compileSource(implementation)).rejects.toThrow("Source requirement is unavailable");
    const wrongVersion = defineSource({ ...notesSource(), sourceId: required.sourceId, version: "2.0.0" });
    await expect(compileSource(implementation, [wrongVersion])).rejects.toThrow("Source requirement is unavailable");
    const wrongCapability = defineSource({
        ...notesSource(),
        sourceId: required.sourceId,
        capabilities: [notesSource().capabilities[1]!],
    });
    await expect(compileSource(implementation, [wrongCapability])).rejects.toThrow("Source requirement is unavailable");
    expect(projections).toBe(0);
});

test("Source dependencies include exact inherited capabilities and optional missing descriptions", async () => {
    const parent = defineSource({ ...notesSource(), sourceId: "example/base" });
    const dependency = defineSource({
        ...notesSource(),
        sourceId: required.sourceId,
        extends: parent,
        capabilities: [
            {
                ...parent.capabilities[0]!,
                id: "notes.status",
                bindings: parent.capabilities[0]!.bindings.map((binding) => ({ ...binding, path: "/status" })),
            },
        ],
    });
    const source = defineSource({ ...notesSource(), requires: [required] });
    const build = await compileSource(implementSource(source), [dependency]);
    expect(build.dependencies.map(({ release }) => release.sourceId)).toEqual(["example/base", required.sourceId]);
    const optional = defineSource({ ...notesSource(), requires: [{ ...required, optional: true }] });
    expect((await compileSource(implementSource(optional))).source.release.requires[0]?.optional).toBe(true);
});

test("Source compilation retains canonical dependency order without changing captured code", async () => {
    const dependency = defineSource({ ...notesSource(), sourceId: required.sourceId });
    const source = defineSource({
        ...notesSource(),
        requires: [{ ...required, capabilityId: "notes.write" }, required],
    });
    const build = await compileSource(implementSource(source), [dependency]);
    expect(build.source.release.requires.map(({ capabilityId }) => capabilityId)).toEqual([
        "notes.read",
        "notes.write",
    ]);
});

test("Source compilation rejects unknown delegation origins and mismatched code-owned policy", async () => {
    const source = defineSource({
        ...notesSource(),
        delegation: {
            sources: ["notes.unknown"],
            allow: [{ sourceId: "*", capabilityId: "*", effect: "query" }],
        },
    });
    await expect(compileSource(implementSource(source))).rejects.toThrow("Unknown Source delegation origin");
    const binding = implementSource(notesSource());
    await expect(
        compileSource({
            ...binding,
            implementation: {
                ...binding.implementation,
                delegation: { sources: ["*"], allow: [{ contractId: "*", capabilityId: "*", effect: "query" }] },
            },
        }),
    ).rejects.toThrow("delegation policy differs from captured code");
});

test("description compilation deduplicates identical coordinates and refuses conflicting connection policy", async () => {
    const first = notesSource("https://first.example.com");
    const same = notesSource("https://first.example.com");
    expect(await compileSourceDescriptions([first, same])).toHaveLength(1);
    await expect(compileSourceDescriptions([first, notesSource("https://second.example.com")])).rejects.toThrow(
        "Conflicting immutable Source definitions",
    );
});
