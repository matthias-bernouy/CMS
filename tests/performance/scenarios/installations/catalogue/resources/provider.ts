import { admitSourceRelease, sourceHostname } from "@bernouy/ulvia-sources";
import { encodePublicationUpload } from "@bernouy/repository/repository/publication";
import { assertCondition } from "../../../queries/types";
import type { CatalogueContract } from "./contract";

/** Controlled report observations describe only the owned metadata fixture; no external business executor is invoked. */
export async function catalogueProvider(
    namespace: string,
    index: number,
    patch: number,
    contracts: readonly CatalogueContract[],
    catalogue: Parameters<typeof admitSourceRelease>[1],
) {
    assertCondition(
        Number.isSafeInteger(index) && index >= 0 && index < 64 && patch >= 0 && patch < 128 && contracts.length <= 64,
        "metadata-catalogue-provider-bound",
    );
    const parent = contracts.at(-1);
    assertCondition(parent, "metadata-source-parent-required");
    const sourceId = `${namespace}/controlled-provider-${index}`;
    const manifest = {
        kind: "source",
        protocol: "ulvia-source/v1",
        schemaDialect: "ulvia-schema/v1",
        publisherId: namespace,
        sourceId,
        name: `Controlled Source ${index} revision ${patch}`,
        version: `${contracts.length}.0.${patch}`,
        hostname: await sourceHostname(sourceId),
        publishedAt: "2026-11-17T00:00:00.000Z",
        capabilities: [],
        requires: [],
        extends: { sourceId: parent.id, version: parent.version, digest: parent.digest },
        connection: {
            buildVersionRange: "^1.0.0",
            endpoint: { allowedOrigins: ["http://ulvia-provider:5103"] },
            configuration: { type: "object", properties: {}, required: [] },
            credentialSlots: [],
        },
    };
    const admission = await admitSourceRelease(manifest, catalogue);
    return {
        kind: "source" as const,
        id: sourceId,
        parent: manifest.extends,
        namespace,
        version: manifest.version,
        digest: admission.digest,
        name: manifest.name,
        canonicalJson: admission.canonicalJson,
        assets: [],
        admission,
        manifest: encodePublicationUpload({
            kind: "source",
            canonicalJson: admission.canonicalJson,
            assets: [],
        }),
        index,
        patch,
    };
}

export type CatalogueProvider = Awaited<ReturnType<typeof catalogueProvider>>;
