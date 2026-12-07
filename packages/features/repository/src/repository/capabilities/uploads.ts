import { isSha256Digest } from "@bernouy/binary-media";
import { RepositoryRequestError } from "../core/errors";
import { manifestPublisher } from "../publication/ownership";
import { parsePublicationUpload, readPublicationMetadata } from "../publication/protocol";
import type { RepositoryCapabilityPorts, RepositoryBinaryInput } from "./interfaces";
import type {
    PublicationBeginInput,
    PublicationAssetInput,
    PublicationStatusInput,
    PublicationYankInput,
    PublicationCheckCollectionInput,
} from "repository/application/registry/interfaces/inputs";
import { repositoryAccount } from "./account";

export function repositoryPublications(ports: RepositoryCapabilityPorts) {
    const owned = async <T>(
        input: PublicationStatusInput,
        account: string | undefined,
        operation: (manifest: Awaited<ReturnType<typeof ports.uploads.describe>>) => Promise<T>,
        signal?: AbortSignal,
        sharedOwnership = false,
    ) => {
        const accountId = repositoryAccount(account);
        return ports.namespaces.execute(
            accountId,
            input.namespace,
            input.namespaceRevision,
            async () => {
                const manifest = await ports.uploads.describe(input.uploadId);
                if (
                    manifest.owner.accountId !== accountId ||
                    manifest.owner.namespace !== input.namespace ||
                    manifest.owner.namespaceRevision !== input.namespaceRevision ||
                    manifestPublisher(manifest) !== input.namespace
                ) {
                    throw new RepositoryRequestError(
                        "REJECTED",
                        "Upload belongs to a different account or ownership revision",
                    );
                }
                return operation(manifest);
            },
            signal,
            sharedOwnership,
        );
    };
    return Object.freeze({
        authorize: (input: PublicationStatusInput, accountId?: string, sourceBuild = false, signal?: AbortSignal) =>
            owned(
                input,
                accountId,
                async (manifest) => {
                    if (sourceBuild && (manifest.kind !== "collection" || manifest.sourceJson === undefined)) {
                        throw new RepositoryRequestError("REJECTED", "A collection build requires editable sources");
                    }
                    return null;
                },
                signal,
                true,
            ),
        async begin(input: PublicationBeginInput, account: string | undefined, binary?: RepositoryBinaryInput) {
            const accountId = repositoryAccount(account);
            return ports.namespaces.execute(
                accountId,
                input.namespace,
                input.namespaceRevision,
                async () => {
                    if (!binary) {
                        throw new RepositoryRequestError("REJECTED", "Publication metadata bytes are required");
                    }
                    const manifest = parsePublicationUpload(
                        await readPublicationMetadata(binary.stream, undefined, binary.contentLength),
                    );
                    if (manifestPublisher(manifest) !== input.namespace) {
                        throw new RepositoryRequestError("REJECTED", "Publication is outside the owned namespace");
                    }
                    return ports.uploads.create(
                        {
                            ...manifest,
                            owner: {
                                accountId,
                                namespace: input.namespace,
                                namespaceRevision: input.namespaceRevision,
                            },
                        },
                        new Date(Date.now() + 60 * 60_000),
                    );
                },
                undefined,
                true,
            );
        },
        status: (input: PublicationStatusInput, accountId?: string) =>
            owned(input, accountId, () => ports.uploads.status(input.uploadId), undefined, true),
        asset: (input: PublicationAssetInput, accountId: string | undefined, binary?: RepositoryBinaryInput) =>
            owned(input, accountId, async () => {
                if (!binary || !isSha256Digest(input.contentDigest)) {
                    throw new RepositoryRequestError("REJECTED", "Asset bytes and their SHA-256 digest are required");
                }
                await ports.uploads.putAsset(
                    input.uploadId,
                    input.assetId,
                    binary.stream,
                    input.contentDigest,
                    binary.contentLength,
                );
                return null;
            }),
        async build(input: PublicationStatusInput, accountId?: string, signal?: AbortSignal) {
            signal?.throwIfAborted();
            await owned(
                input,
                accountId,
                async (manifest) => {
                    if (
                        manifest.kind !== "collection" ||
                        manifest.sourceJson === undefined ||
                        !ports.registry.buildCollection
                    ) {
                        throw new RepositoryRequestError("REJECTED", "Repository source builds are unavailable");
                    }
                },
                signal,
                true,
            );
            const result = await ports.uploads.commit(input.uploadId, (envelope) =>
                ports.registry.buildCollection!(
                    envelope,
                    (publish) => owned(input, accountId, publish, signal, true),
                    signal,
                ),
            );
            if (result.kind !== "collection") {
                throw new RepositoryRequestError("REJECTED", "A source build returned a different artifact kind");
            }
            return { kind: "collection" as const, added: result.added, digest: result.digest };
        },
        commit: (input: PublicationStatusInput, accountId?: string, includeWorkflows = false) =>
            owned(input, accountId, async (manifest) => {
                if (manifest.kind === "workflow" && !includeWorkflows) {
                    throw new RepositoryRequestError(
                        "REJECTED",
                        "Workflow uploads require the artifact commit capability",
                    );
                }
                const result = await ports.uploads.commit(input.uploadId, (envelope) =>
                    ports.registry.publish(envelope),
                );
                return { kind: result.kind, added: result.added, digest: result.digest };
            }),
        abort: (input: PublicationStatusInput, accountId?: string) =>
            owned(input, accountId, async () => {
                await ports.uploads.abort(input.uploadId);
                return null;
            }),
        async yank(input: PublicationYankInput, accountId?: string) {
            return ports.namespaces.execute(
                repositoryAccount(accountId),
                input.publisherId,
                input.namespaceRevision,
                async () => {
                    await ports.registry.setYank(input, input.reason, input.expectedRevision);
                    if (!ports.registry.getPublicationState) {
                        throw new RepositoryRequestError("NOT_FOUND");
                    }
                    return ports.registry.getPublicationState(input);
                },
            );
        },
        async checkCollection(input: PublicationCheckCollectionInput, accountId?: string) {
            return ports.namespaces.execute(
                repositoryAccount(accountId),
                input.namespace,
                input.namespaceRevision,
                async () => {
                    if (!ports.registry.checkCollection) {
                        throw new RepositoryRequestError("NOT_FOUND");
                    }
                    return ports.registry.checkCollection(input.canonicalJson, input.namespace);
                },
            );
        },
    });
}
