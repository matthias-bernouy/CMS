import { expect, test } from "bun:test";
import { defineSource, implementSource } from "@bernouy/ulvia-sdk";
import { compileSource, createSourceArtifact } from "@bernouy/ulvia-sdk/build";
import { loadSource } from "@bernouy/ulvia-sdk/runtime";
import { notesSource } from "./support";

test("shipped Source claims retain native coordinates, code-owned order and exact delegation", async () => {
    const dependency = defineSource({ ...notesSource(), sourceId: "example/dependency" });
    const requirement = {
        sourceId: dependency.sourceId,
        capabilityId: "notes.read",
        versionRange: "^1.0.0",
        optional: false,
    };
    const definition = defineSource({
        ...notesSource(),
        requires: [{ ...requirement, capabilityId: "notes.write" }, requirement],
        delegation: {
            sources: ["notes.write", "notes.read"],
            allow: [
                { sourceId: dependency.sourceId, capabilityId: "notes.write", effect: "command" },
                { sourceId: dependency.sourceId, capabilityId: "notes.read", effect: "query" },
            ],
        },
    });
    let projections = 0;
    const binding = implementSource(definition, {
        services: (_dependencies: {}) => {
            projections++;
            return { notes: { read: () => "ready", write: (_value: string) => {} } };
        },
    });
    const artifact = await createSourceArtifact(await compileSource(binding, [dependency]));
    expect(artifact.implementations[0]!.requires).toEqual(definition.requires);
    expect(artifact.implementations[0]!.delegation).toEqual(definition.delegation);
    await loadSource(binding, artifact);
    expect(projections).toBe(0);
    for (const patch of [
        { contractId: definition.sourceId },
        { requires: [{ ...requirement, contractId: requirement.sourceId }] },
        {
            requires: [
                {
                    contractId: requirement.sourceId,
                    capabilityId: requirement.capabilityId,
                    versionRange: requirement.versionRange,
                    optional: false,
                },
            ],
        },
        {
            delegation: {
                sources: ["notes.read"],
                allow: [{ contractId: dependency.sourceId, capabilityId: "notes.read", effect: "query" }],
            },
        },
    ]) {
        const invalid = { ...artifact, implementations: [{ ...artifact.implementations[0]!, ...patch }] };
        await expect(loadSource(binding, invalid)).rejects.toThrow();
        expect(projections).toBe(0);
    }
});
