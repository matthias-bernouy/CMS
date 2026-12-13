import { sha256Digest } from "@bernouy/binary-media";
import { admitSourceRelease, sourceHostname } from "@bernouy/ulvia-sources";
import type { AdmittedSourceRelease } from "@bernouy/ulvia-sources";
import type { StoredSourceSelections, SourceSelectionStateHead } from "@bernouy/ulvia-sources/runtime";
import { nativeDocumentationSource } from "../../../../src/runtime/instances/composition/documentation/source";

export async function documentationFixture() {
    const bytes = new TextEncoder().encode("# Shared reference\n\nA Source ancestor owns this guide.\n");
    const sources = new Map<string, AdmittedSourceRelease>();
    const scope = { instanceId: "instance", siteId: "default" };
    const create = async (id: string, parent?: AdmittedSourceRelease, large = false) => {
        const source = await admitSourceRelease(
            {
                kind: "source",
                protocol: "ulvia-source/v1",
                schemaDialect: "ulvia-schema/v1",
                publisherId: "ulvia",
                sourceId: id,
                hostname: await sourceHostname(id),
                publishedAt: "2026-11-17T00:00:00.000Z",
                requires: [],
                name: "Example",
                version: "1.0.0",
                ...(parent
                    ? {
                          extends: {
                              sourceId: parent.release.sourceId,
                              version: parent.release.version,
                              digest: parent.digest,
                          },
                      }
                    : {
                          documentation: [
                              {
                                  path: "guide.md",
                                  title: "Shared reference",
                                  byteLength: bytes.byteLength,
                                  digest: await sha256Digest(bytes),
                              },
                          ],
                      }),
                capabilities: Array.from({ length: large ? 200 : 1 }, (_unused, index) => ({
                    id: `${id.split(".").at(-1)}.read${index}`,
                    ...(large ? { description: "x".repeat(4096) } : {}),
                    access: "admin",
                    behavior: { effect: "query", execution: "sync", sensitive: false },
                    input: { type: "object", properties: {}, required: [] },
                    output: { type: "object", properties: {}, required: [] },
                    errors: [],
                    bindings: [
                        {
                            id: "http",
                            transport: "http",
                            method: "GET",
                            path: `/${id.split(".").at(-1)}/${index}`,
                            response: {
                                successStatuses: [200],
                                contentTypes: ["application/json"],
                                errorStatuses: {},
                            },
                        },
                    ],
                })),
            },
            { get: async (id) => sources.get(id) ?? null },
            parent ? [] : [{ id: "docs/guide.md", bytes }],
        );
        sources.set(id, source);
        return source;
    };
    const parent = await create("ulvia/example.parent");
    const middle = await create("ulvia/example.middle", parent);
    const leaf = await create("ulvia/example.leaf", middle);
    const counterfeit = await admitSourceRelease(
        { ...parent.release, name: "Substituted Source" },
        { get: async (id) => sources.get(id) ?? null },
        [{ id: "docs/guide.md", bytes }],
    );
    let selectedSources = [leaf];
    let revision = 1;
    let available = true;
    let metadataReads = 0;
    let reads = 0;
    let substitute = false;
    let wait = async () => {};
    const key = () => `sha256:${String(revision).padStart(64, "0")}`;
    const head = (): SourceSelectionStateHead => ({ ...scope, revision, stateDigest: key() });
    const selected = (): StoredSourceSelections => ({
        ...scope,
        format: "ulvia-source-selections/v1",
        revision,
        selections: selectedSources.map((source) => ({
            ...scope,
            sourceId: source.release.sourceId,
            version: source.release.version,
            digest: source.digest,
            installationId: "installed",
        })),
        grants: { default: "allow-selected", denied: [] },
        review: { planDigest: key(), installations: [] },
        updatedAt: "2026-11-17T00:00:00.000Z",
    });
    const source = nativeDocumentationSource({
        scope,
        selections: { current: async () => (available ? head() : null), get: async () => selected() },
        sources: {
            get: async (id) => {
                metadataReads++;
                await wait();
                return substitute && id === parent.release.sourceId ? counterfeit : (sources.get(id) ?? null);
            },
            readAsset: async (digest, id) => {
                reads++;
                return digest === parent.digest && id === "docs/guide.md" ? new Blob([bytes]) : null;
            },
        },
    });
    return {
        source,
        parent,
        bytes,
        reads: () => reads,
        metadataReads: () => metadataReads,
        revise: () => {
            revision++;
        },
        remove: () => {
            available = false;
        },
        substitute: () => {
            substitute = true;
            revision++;
        },
        pause: (value: () => Promise<void>) => {
            wait = value;
        },
        selectChildren: async (count: number, large = false) => {
            selectedSources = [];
            for (let index = 0; index < count; index++) {
                selectedSources.push(await create(`ulvia/example.bounded${index}`, parent, large));
            }
            revision++;
        },
    };
}
