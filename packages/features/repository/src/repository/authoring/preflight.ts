import { DEFAULT_COLLECTION_LIMITS } from "repository/collections/core/limits";
import { NamespaceAccessError } from "./namespaces";
import type { RepositoryNamespaceCredential } from "../publication/transport/credentials";
import type { AdmittedCollectionRelease } from "repository/collections/interfaces/CollectionAdmission";
import { RepositoryConnection } from "../publication/transport/connection";
import { RepositoryRequestError } from "../core/errors";
import { CollectionPreparationError } from "./preparations/errors";
import type { CollectionPublisher } from "./CollectionAuthoring";

export type PublicationPreflight = Readonly<{
    state: "complete" | "incomplete";
    repositoryId: string | null;
    origin: string;
    reason?: string;
}>;

export async function collectionPreflight(
    publisher: CollectionPublisher,
    artifact: AdmittedCollectionRelease,
): Promise<PublicationPreflight> {
    const status = await publisher.connectionStatus();
    const result = {
        state: "incomplete" as const,
        repositoryId: status.repositoryId,
        origin: new URL(publisher.repositoryUrl).origin,
    };
    if (!status.configured || Buffer.byteLength(artifact.canonicalJson) > DEFAULT_COLLECTION_LIMITS.maxDocumentBytes) {
        return {
            ...result,
            reason: !status.configured
                ? "The Repository connection is not configured."
                : "Candidate metadata exceeds the preflight byte limit.",
        };
    }
    let credential: RepositoryNamespaceCredential;
    try {
        credential = await publisher.credential(artifact.release.publisherId);
    } catch (error) {
        if (error instanceof RepositoryRequestError || error instanceof NamespaceAccessError) {
            throw error;
        }
        return { ...result, reason: "Current namespace credentials could not be verified." };
    }
    try {
        const connection = new RepositoryConnection(publisher.repositoryUrl, credential, publisher);
        const response = (await connection.json(
            "v1/publications/check-collection",
            "QUERY",
            {
                namespace: credential.namespace,
                namespaceRevision: credential.revision,
                canonicalJson: artifact.canonicalJson,
            },
            true,
            4096,
        )) as { complete?: unknown; digest?: unknown };
        if (response?.digest !== artifact.digest || typeof response.complete !== "boolean") {
            return {
                ...result,
                reason: "The Repository returned an invalid preflight response or a different candidate digest.",
            };
        }
        return {
            ...result,
            state: response.complete ? "complete" : "incomplete",
            ...(!response.complete
                ? { reason: "Publication history exceeds the Repository preflight evidence budget." }
                : {}),
        };
    } catch (error) {
        if (error instanceof RepositoryRequestError && error.publicationCode) {
            throw new CollectionPreparationError(error.message, [
                {
                    code: `collection.publication.${error.publicationCode}`,
                    severity: "error",
                    message: error.message,
                    location: {
                        path: "definition.json",
                        attribute: "version",
                        ...(error.publicationResource?.kind === "bloc" ? { blocId: error.publicationResource.id } : {}),
                    },
                },
            ]);
        }
        return {
            ...result,
            reason:
                error instanceof RepositoryRequestError
                    ? error.message
                    : "The Repository publication-history check is unavailable.",
        };
    }
}
