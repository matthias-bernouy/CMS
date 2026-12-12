import type { SourceDefinition } from "../interfaces";
import { SOURCE_FIXTURE_LIMITS } from "@bernouy/ulvia-sources";
import { ownCapabilities } from "ulvia-sdk/compiler/contracts/capabilitySources";
import { compileCapability } from "ulvia-sdk/compiler/contracts/capabilities";
import { compileEvents } from "ulvia-sdk/compiler/contracts/events";
import { snapshotDocuments } from "ulvia-sdk/compiler/contracts/documents";
import { snapshotFixtures } from "ulvia-sdk/compiler/contracts/fixtures";
import { compileSchema } from "ulvia-sdk/schema/compile";
import { SDK_BUILD_LIMITS } from "ulvia-sdk/compiler/limits";
import type { CapabilityDefinition, ContractEventDefinition } from "@bernouy/ulvia-sources/language";
import type { UlviaSchema } from "@bernouy/ulvia-sources/language/schema";

type SnapshotMetadata = Omit<
    SourceDefinition,
    "extends" | "capabilities" | "events" | "connection" | "documents" | "fixtures" | "mapError"
> & {
    readonly schemaDialect: "ulvia-schema/v1";
    readonly capabilities: readonly CapabilityDefinition[];
    readonly events?: readonly ContractEventDefinition[];
    readonly connection?: Omit<NonNullable<SourceDefinition["connection"]>, "configuration"> & {
        readonly configuration: UlviaSchema;
    };
};
interface SourceDescriptionSnapshot {
    readonly parent?: { readonly sourceId: string; readonly version: string };
    readonly documents: ReturnType<typeof snapshotDocuments>;
    readonly fixtures: ReturnType<typeof snapshotFixtures>;
    readonly metadata: SnapshotMetadata;
}

/** Capture metadata, schemas and authored bytes synchronously before hashing or linking code. */
export function snapshotSourceDescriptions(
    definitions: readonly SourceDefinition[],
): readonly SourceDescriptionSnapshot[] {
    if (definitions.length > SDK_BUILD_LIMITS.contracts) {
        throw new TypeError("Too many root Source definitions");
    }
    const ordered: SourceDefinition[] = [];
    const visiting = new Set<SourceDefinition>();
    const visited = new Set<SourceDefinition>();
    function visit(source: SourceDefinition): void {
        if (visiting.has(source) || visiting.size >= 24) {
            throw new TypeError("Cyclic or oversized Source lineage");
        }
        if (visited.has(source)) {
            return;
        }
        if (visiting.size + visited.size >= SDK_BUILD_LIMITS.contracts) {
            throw new TypeError("Source graph exceeds its compilation budget");
        }
        visiting.add(source);
        if (source.extends) {
            visit(source.extends);
        }
        visiting.delete(source);
        visited.add(source);
        ordered.push(source);
    }
    definitions.forEach(visit);
    return ordered.map((source) => ({
        parent: source.extends ? { sourceId: source.extends.sourceId, version: source.extends.version } : undefined,
        documents: snapshotDocuments(source.documents),
        fixtures: snapshotFixtures(source.fixtures, {
            fixtureBytes: SOURCE_FIXTURE_LIMITS.assetBytes,
            totalFixtureBytes: SOURCE_FIXTURE_LIMITS.assetBundleBytes,
        }),
        metadata: {
            ...structuredClone({
                sourceId: source.sourceId,
                name: source.name,
                publisherId: source.publisherId,
                version: source.version,
                ...(source.description === undefined ? {} : { description: source.description }),
                ...(source.catalogue === undefined ? {} : { catalogue: source.catalogue }),
                ...(source.hostname === undefined ? {} : { hostname: source.hostname }),
                publishedAt: source.publishedAt,
                requires: source.requires,
                ...(source.delegation ? { delegation: source.delegation } : {}),
                ...(source.connection
                    ? {
                          connection: {
                              ...source.connection,
                              configuration: compileSchema(
                                  source.connection.configuration,
                                  "$.connection.configuration",
                              ),
                          },
                      }
                    : {}),
            }),
            schemaDialect: "ulvia-schema/v1" as const,
            capabilities: ownCapabilities(source)
                .sort((left, right) => (left.id < right.id ? -1 : left.id > right.id ? 1 : 0))
                .map(compileCapability),
            ...(source.events === undefined ? {} : { events: compileEvents(source.events) }),
        },
    }));
}
