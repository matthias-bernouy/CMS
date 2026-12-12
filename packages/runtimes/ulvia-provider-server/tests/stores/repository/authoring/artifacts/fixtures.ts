import { join } from "node:path";
import { RepositoryAuthoring } from "@bernouy/repository/repository/authoring";
import type { SourceAsset } from "@bernouy/repository/repository/authoring";
import { authoringFixture } from "../fixture";

export const sourceId = "community/notes";
export function capabilitySourceSnapshot(version = "1.0.0") {
    return JSON.stringify({
        files: [
            {
                path: "definition.json",
                content: JSON.stringify({
                    kind: "source",
                    protocol: "ulvia-source/v1",
                    schemaDialect: "ulvia-schema/v1",
                    sourceId,
                    publisherId: "community",
                    version,
                    name: "Notes",
                    hostname: "notes.community.cluster",
                    publishedAt: "2026-12-12T00:00:00Z",
                    requires: [],
                }),
            },
            {
                path: "capabilities/queries/read.json",
                content: JSON.stringify({
                    id: "read",
                    access: "public",
                    behavior: { effect: "query", execution: "sync", sensitive: false },
                    input: { type: "object", properties: {}, required: [] },
                    output: { type: "string", maxLength: 128 },
                    errors: [],
                    bindings: [
                        {
                            id: "http",
                            transport: "http",
                            method: "GET",
                            path: "/read",
                            input: {},
                            response: { successStatuses: [200], contentTypes: ["application/json"], errorStatuses: {} },
                        },
                    ],
                    docs: ["overview.md"],
                }),
            },
            { path: "docs/overview.md", content: "# Notes\n\nRead notes from the provider.\n" },
        ],
    });
}
export function dependentSourceSnapshot(_digest?: string, version = "1.0.0") {
    const source = JSON.parse(capabilitySourceSnapshot(version));
    const definition = JSON.parse(source.files[0].content);
    definition.sourceId = "community/dependent-notes";
    definition.hostname = "dependent--hnotes.community.cluster";
    definition.requires = [{ sourceId, versionRange: "^1.0.0", capabilityId: "read", optional: false }];
    source.files[0].content = JSON.stringify(definition);
    return JSON.stringify(source);
}
export async function artifactFixture(readAsset?: (asset: SourceAsset) => Promise<Blob>) {
    const f = await authoringFixture();
    const host = {
        root: join(f.root, "preparations"),
        contracts: f.contracts,
        sources: f.sources,
        readAsset:
            readAsset ??
            (async () => {
                throw new Error("Unexpected asset read");
            }),
    };
    return { ...f, host, artifacts: new RepositoryAuthoring(host, f.publisher) };
}
