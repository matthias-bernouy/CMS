import { verifySourceReleaseGraphJson } from "@bernouy/ulvia-sources";
import type { AdmittedSourceRelease } from "@bernouy/ulvia-sources";
import { resourcePublisher } from "@bernouy/ulvia-sources/language/protocol";
import { parseWorkflowManifest } from "@bernouy/workflows/manifest";
import type { RepositoryFetch } from "repository/repository-http/getBytes";
import { contractAssetDefinitions } from "@bernouy/ulvia-sources/language/documentation";
import { isSha256Digest } from "@bernouy/binary-media";
import { parseCollectionReleaseJson } from "repository/collections/core/parsing/parseCollectionRelease";
import { verifyStoredContractReleaseJson, parseContractReleaseJson } from "@bernouy/ulvia-sources/language";
import { parseProviderManifestJson } from "@bernouy/ulvia-sources/execution";
import { MAX_REPOSITORY_RESPONSE_BYTES } from "repository/repository-http/getBytes";
import { boundedResponseBytes, repositoryUrl } from "repository/repository/publication/transport/index";
import type {
    PublicationEnvelope,
    RepositoryPublicationTracking,
    RemoteCoordinate,
    RepositoryArtifactKind,
    RepositoryDownloadAsset,
} from "repository/repository/publication/types";
import { RemoteRepositoryWriter } from "./writer";
import type { RepositoryNamespaceCredential } from "./transport/credentials";
import { boundedStream, verifiedAsset } from "./transport/assets";

export type { RemoteCoordinate } from "./types";

const FETCH_CONCURRENCY = 4;

export interface RepositoryAssetDownloadSink {
    get(asset: RepositoryDownloadAsset): Promise<Blob | Uint8Array | null>;
    store(asset: RepositoryDownloadAsset, body: ReadableStream<Uint8Array>): Promise<Blob | Uint8Array>;
}

export class RemoteRepositoryClient {
    private readonly base: URL;
    private readonly writer: RemoteRepositoryWriter;
    private readonly request: RepositoryFetch;

    constructor(
        baseUrl: string,
        credential?: RepositoryNamespaceCredential,
        options: Readonly<{ allowInsecureHttp?: boolean; request?: RepositoryFetch }> = {},
    ) {
        this.base = repositoryUrl(baseUrl, options);
        this.request = options.request ?? ((url, init) => fetch(url, init));
        this.writer = new RemoteRepositoryWriter(this.base, credential, this.request);
    }

    async pull(
        coordinate: RemoteCoordinate,
        assetSink?: RepositoryAssetDownloadSink,
    ): Promise<PublicationEnvelope & { expectedDigest: string }> {
        const path = releasePath(coordinate);
        const response = await this.get(path, MAX_REPOSITORY_RESPONSE_BYTES, "application/json");
        const canonicalJson = new TextDecoder("utf-8", { fatal: true }).decode(response.bytes);
        let source: AdmittedSourceRelease | undefined;
        if (coordinate.kind === "source") {
            source = await verifySourceReleaseGraphJson(canonicalJson, response.digest, async (pin) => {
                const parent = await this.get(
                    releasePath({
                        kind: "source",
                        publisherId: resourcePublisher(pin.sourceId),
                        id: pin.sourceId,
                        version: pin.version,
                    }),
                    MAX_REPOSITORY_RESPONSE_BYTES,
                    "application/json",
                );
                if (parent.digest !== pin.digest) {
                    throw new TypeError("Source parent response digest mismatch");
                }
                return parent.bytes;
            });
            if (
                source.release.sourceId !== coordinate.id ||
                source.release.publisherId !== coordinate.publisherId ||
                source.release.version !== coordinate.version
            ) {
                throw new TypeError("Source response coordinate mismatch");
            }
        } else {
            assertCoordinate(coordinate, canonicalJson);
        }
        const assets = await this.assets(coordinate, canonicalJson, assetSink, source);
        return { kind: coordinate.kind, canonicalJson, assets, expectedDigest: response.digest };
    }

    async push(
        envelope: PublicationEnvelope,
        tracking?: RepositoryPublicationTracking,
    ): Promise<{ added: boolean; digest: string }> {
        return this.writer.push(envelope, tracking);
    }

    async pullContractAsset(coordinate: RemoteCoordinate, expectedDigest: string, assetId: string) {
        if (coordinate.kind !== "contract") {
            throw new Error("Expected a contract asset reference");
        }
        const response = await this.get(releasePath(coordinate), MAX_REPOSITORY_RESPONSE_BYTES, "application/json");
        assertCoordinate(coordinate, new TextDecoder("utf-8", { fatal: true }).decode(response.bytes));
        const metadata = await verifyStoredContractReleaseJson(response.bytes, expectedDigest);
        if (metadata.digest !== expectedDigest || response.digest !== expectedDigest) {
            throw new Error("Contract source asset release digest mismatch");
        }
        const definition = contractAssetDefinitions(metadata.release).find((asset) => asset.id === assetId);
        if (!definition) {
            throw new Error("Contract source asset is unavailable");
        }
        const path = `v1/assets/contract/${encodeURIComponent(coordinate.publisherId)}/${encodeURIComponent(coordinate.id)}/${encodeURIComponent(coordinate.version)}/${encodeURIComponent(assetId)}`;
        return this.asset(path, definition);
    }

    async yank(coordinate: RemoteCoordinate, reason: string | null): Promise<void> {
        return this.writer.yank(coordinate, reason);
    }

    private async assets(
        coordinate: RemoteCoordinate,
        canonicalJson: string,
        assetSink?: RepositoryAssetDownloadSink,
        source?: AdmittedSourceRelease,
    ) {
        if (coordinate.kind === "provider-manifest" || coordinate.kind === "workflow") {
            return [];
        }
        const definitions = source
            ? contractAssetDefinitions({
                  ...source.release,
                  contractId: source.release.sourceId,
                  kind: "contract",
                  protocol: "ulvia-provider/v1",
                  extends: undefined,
              })
            : coordinate.kind === "collection"
              ? parseCollectionReleaseJson(canonicalJson).assets
              : contractAssetDefinitions(parseContractReleaseJson(canonicalJson));

        const assets = new Array<{ id: string; bytes: Uint8Array | Blob }>(definitions.length);
        let nextIndex = 0;
        const fetchNext = async () => {
            while (nextIndex < definitions.length) {
                const index = nextIndex++;
                const definition = definitions[index]!;
                const path = `v1/assets/${coordinate.kind}/${encodeURIComponent(coordinate.publisherId)}/${encodeURIComponent(coordinate.id)}/${encodeURIComponent(coordinate.version)}/${encodeURIComponent(definition.id)}`;
                const bytes = await this.asset(path, definition, assetSink);
                assets[index] = { id: definition.id, bytes };
            }
        };
        await Promise.all(Array.from({ length: Math.min(FETCH_CONCURRENCY, definitions.length) }, fetchNext));
        return assets;
    }

    private async asset(
        path: string,
        definition: RepositoryDownloadAsset,
        sink?: RepositoryAssetDownloadSink,
    ): Promise<Blob | Uint8Array> {
        const cached = await sink?.get(definition);
        if (cached && (await verifiedAsset(cached, definition))) {
            return cached;
        }
        const response = await this.request(new URL(path, this.base), {
            headers: { Accept: definition.mediaType },
            redirect: "error",
            signal: AbortSignal.timeout(120_000),
        });
        if (!response.ok || !response.body) {
            await response.body?.cancel().catch(() => undefined);
            throw new Error(`Repository download failed (${response.status})`);
        }
        const declared = Number(response.headers.get("content-length"));
        if (Number.isFinite(declared) && declared > definition.byteLength) {
            await response.body.cancel().catch(() => undefined);
            throw new Error("Repository response exceeds its declared byte limit");
        }
        const digestHeader = response.headers.get("etag")?.replace(/^"|"$/gu, "");
        if (digestHeader !== definition.digest) {
            await response.body.cancel().catch(() => undefined);
            throw new Error("Repository asset digest does not match its declaration");
        }
        const bytes = sink
            ? await sink.store(definition, boundedStream(response.body, definition.byteLength))
            : await boundedResponseBytes(response, definition.byteLength);
        if (!(await verifiedAsset(bytes, definition))) {
            throw new Error("Repository asset bytes do not match their declaration");
        }
        return bytes;
    }

    private async get(path: string, maxBytes: number, accept: string) {
        const response = await this.request(new URL(path, this.base), {
            headers: { Accept: accept },
            redirect: "error",
            signal: AbortSignal.timeout(30_000),
        });
        if (!response.ok || !response.body) {
            await response.body?.cancel().catch(() => undefined);
            throw new Error(`Repository download failed (${response.status})`);
        }
        const bytes = await boundedResponseBytes(response, maxBytes);
        const digestHeader = response.headers.get("etag")?.replace(/^"|"$/gu, "");
        if (!isSha256Digest(digestHeader)) {
            throw new Error("Repository response has no valid immutable digest");
        }
        return { bytes, digest: digestHeader };
    }
}

function assertCoordinate(coordinate: RemoteCoordinate, canonicalJson: string): void {
    const actual = readCoordinate(coordinate.kind, canonicalJson);
    if (
        actual.publisherId !== coordinate.publisherId ||
        actual.id !== coordinate.id ||
        actual.version !== coordinate.version
    ) {
        throw new Error("Repository returned a release that does not match the requested coordinate");
    }
}

function readCoordinate(kind: RepositoryArtifactKind, canonicalJson: string): Omit<RemoteCoordinate, "kind"> {
    if (kind === "collection") {
        const release = parseCollectionReleaseJson(canonicalJson);
        return { publisherId: release.publisherId, id: release.collectionId, version: release.version };
    }
    if (kind === "contract") {
        const release = parseContractReleaseJson(canonicalJson);
        return { publisherId: release.publisherId, id: release.contractId, version: release.version };
    }
    if (kind === "workflow") {
        const manifest = parseWorkflowManifest(canonicalJson);
        return { publisherId: manifest.publisherId, id: manifest.workflowId, version: manifest.version };
    }
    const manifest = parseProviderManifestJson(canonicalJson);
    return {
        publisherId: manifest.provenance.publisherId,
        id: manifest.providerId,
        version: manifest.version,
    };
}

function releasePath(coordinate: RemoteCoordinate): string {
    return `v1/releases/${coordinate.kind}/${encodeURIComponent(coordinate.publisherId)}/${encodeURIComponent(coordinate.id)}/${encodeURIComponent(coordinate.version)}`;
}
