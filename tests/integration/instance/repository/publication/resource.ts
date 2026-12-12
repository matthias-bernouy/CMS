import { sha256Digest } from "@bernouy/binary-media";
import { admitSourceRelease } from "@bernouy/ulvia-sources";
import { encodePublicationUpload } from "@bernouy/repository/repository/publication";

export async function sampleSource(namespace: string, version = "1.0.0") {
    const bytes = new TextEncoder().encode("# Greeting examples\n\nVerified immutable fixture bytes.\n");
    const asset = {
        id: "docs/readme.md",
        byteLength: bytes.byteLength,
        digest: await sha256Digest(bytes),
        mediaType: "text/markdown",
    };
    const admission = await admitSourceRelease(
        {
            kind: "source",
            protocol: "ulvia-source/v1",
            schemaDialect: "ulvia-schema/v1",
            sourceId: `${namespace}/greeting`,
            hostname: "journey.invalid",
            requires: [],
            publishedAt: "2026-12-12T00:00:00Z",
            publisherId: namespace,
            version,
            name: "Greeting examples",
            description: "Reusable greeting examples for the Repository journey.",
            documentation: [
                { path: "readme.md", title: "Greeting examples", byteLength: asset.byteLength, digest: asset.digest },
            ],
            capabilities: [
                {
                    id: "greeting",
                    docs: ["readme.md"],
                    access: "public",
                    behavior: { effect: "query", execution: "sync", sensitive: false },
                    input: { type: "object", properties: {}, required: [] },
                    output: { type: "string", maxLength: 32 },
                    errors: [],
                    bindings: [
                        {
                            id: "http",
                            transport: "http",
                            method: "GET",
                            path: "/greeting",
                            input: {},
                            response: { successStatuses: [200], contentTypes: ["application/json"], errorStatuses: {} },
                        },
                    ],
                },
            ],
        },
        { get: async () => null },
        [{ id: asset.id, bytes }],
    );
    const manifest = new TextDecoder().decode(
        encodePublicationUpload({
            kind: "source",
            canonicalJson: admission.canonicalJson,
            assets: [{ id: asset.id, byteLength: asset.byteLength, digest: asset.digest }],
        }),
    );
    return { bytes, asset, manifest, digest: admission.digest, id: admission.release.sourceId, version, namespace };
}
