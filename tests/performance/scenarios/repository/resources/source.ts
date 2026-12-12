import { sha256Digest } from "@bernouy/binary-media";
import { admitSourceRelease, sourceHostname } from "@bernouy/ulvia-sources";
import { encodePublicationUpload } from "@bernouy/repository/repository/publication";
import { capability } from "../../../fixtures/inventory";

/** A real admitted Source and immutable documentation asset, never a mocked Registry result. */
export async function publicationSource(
    namespace: string,
    version = "1.0.0",
    padding = 0,
    options: Readonly<{ resource?: string; name?: string; description?: string }> = {},
) {
    const bytes = new TextEncoder().encode(
        `# ${options.name ?? "Performance publication"}\n\nImmutable documentation fixture.\n${"x".repeat(padding)}`,
    );
    const asset = {
        id: "docs/readme.md",
        byteLength: bytes.byteLength,
        digest: await sha256Digest(bytes),
        mediaType: "text/markdown",
    };
    const identity = {
        kind: "source" as const,
        protocol: "ulvia-source/v1" as const,
        schemaDialect: "ulvia-schema/v1" as const,
        publisherId: namespace,
        sourceId: `${namespace}/${options.resource ?? "publication-fixture"}`,
        hostname: await sourceHostname(`${namespace}/${options.resource ?? "publication-fixture"}`),
        publishedAt: new Date().toISOString(),
        requires: [],
        name: options.name ?? "Performance publication",
        ...(options.description === undefined ? {} : { description: options.description }),
        version,
    };
    const read = { ...capability(), docs: ["readme.md"] };
    const admitted = await admitSourceRelease(
        {
            ...identity,
            documentation: [
                { path: "readme.md", title: identity.name, byteLength: asset.byteLength, digest: asset.digest },
            ],
            capabilities: [read],
        },
        { get: async () => null },
        [{ id: asset.id, bytes }],
    );
    const manifest = encodePublicationUpload({
        kind: "source",
        canonicalJson: admitted.canonicalJson,
        assets: [{ id: asset.id, byteLength: asset.byteLength, digest: asset.digest }],
    });
    const sourceJson = JSON.stringify({
        files: [
            { path: "definition.json", content: JSON.stringify(identity) },
            { path: "capabilities/read.json", content: JSON.stringify(read) },
            { path: asset.id, content: new TextDecoder().decode(bytes) },
        ],
    });
    return {
        ...identity,
        namespace,
        bytes,
        asset,
        manifest,
        sourceJson,
        canonicalJson: admitted.canonicalJson,
        digest: admitted.digest,
    };
}
