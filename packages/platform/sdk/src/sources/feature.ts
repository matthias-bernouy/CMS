import { defineFeature } from "ulvia-sdk/definitions/defineFeature";
import type { FeatureDefinition } from "ulvia-sdk/interfaces/features";
import type { SourceDefinition, SourceFeature } from "./interfaces";

const features = new WeakMap<SourceDefinition, FeatureDefinition>();

/** Private execution projection; callers author and publish the source only. */
export function sourceFeature<Source extends SourceDefinition>(
    source: Source,
    visiting = new Set<SourceDefinition>(),
): SourceFeature<Source> {
    if (visiting.has(source) || visiting.size >= 24) {
        throw new TypeError("Cyclic or oversized source lineage");
    }
    const existing = features.get(source);
    if (existing) {
        return existing as SourceFeature<Source>;
    }
    visiting.add(source);
    const projected = defineFeature<FeatureDefinition>({
        contractId: source.sourceId,
        name: source.name,
        publisherId: source.publisherId,
        version: source.version,
        capabilities: source.capabilities,
        ...(source.description === undefined ? {} : { description: source.description }),
        ...(source.catalogue === undefined ? {} : { catalogue: source.catalogue }),
        ...(source.events === undefined ? {} : { events: source.events }),
        ...(source.mapError === undefined ? {} : { mapError: source.mapError }),
        ...(source.documents === undefined ? {} : { documents: source.documents }),
        ...(source.fixtures === undefined ? {} : { fixtures: source.fixtures }),
        ...(source.extends ? { extends: sourceFeature(source.extends, visiting) } : {}),
    });
    visiting.delete(source);
    features.set(source, projected);
    return projected as SourceFeature<Source>;
}
