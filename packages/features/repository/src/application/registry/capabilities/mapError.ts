import type { FeatureErrorMapper } from "@bernouy/ulvia-sdk";
import { ReleaseValidationError } from "@bernouy/ulvia-sources/language";
import { ProviderManifestValidationError } from "@bernouy/ulvia-sources/execution";
import { CollectionValidationError, CollectionPublicationError } from "repository/collections/core/errors";
import { RepositoryRequestError } from "repository/repository/core/errors";
import { CollectionPublicationBuildError } from "repository/repository/core/publicationDiagnostics";
import { RepositoryDiscoveryError } from "repository/repository/search/core/errors";
import { repositoryFailureDetails, repositoryFailureMessage } from "repository/repository-http/failure";

export const mapRepositoryError: FeatureErrorMapper = (cause) => {
    const dependency = repositoryFailureDetails(cause);
    if (dependency && (dependency.reason !== "http" || (dependency.status ?? 0) >= 500)) {
        return {
            code: "CORE_UNAVAILABLE",
            output: { message: repositoryFailureMessage(dependency), repositoryFailure: dependency },
        };
    }
    if (cause instanceof CollectionPublicationBuildError) {
        return {
            code: "REJECTED",
            output: { message: cause.message, publicationDiagnostic: cause.publicationDiagnostic },
        };
    }
    if (cause instanceof RepositoryRequestError || cause instanceof RepositoryDiscoveryError) {
        return {
            code: cause.code,
            output:
                cause instanceof RepositoryRequestError && cause.publicationCode
                    ? {
                          message: cause.message,
                          publicationCode: cause.publicationCode,
                          ...(cause.publicationResource ? { publicationResource: cause.publicationResource } : {}),
                      }
                    : {
                          message:
                              cause instanceof RepositoryRequestError
                                  ? cause.message
                                  : "The Repository request was refused.",
                      },
        };
    }
    if (cause instanceof CollectionPublicationError) {
        return {
            code: "REJECTED",
            output: {
                message: cause.message,
                publicationCode: cause.publicationCode,
                ...(cause.publicationResource ? { publicationResource: cause.publicationResource } : {}),
            },
        };
    }
    if (
        cause instanceof ReleaseValidationError ||
        cause instanceof CollectionValidationError ||
        cause instanceof ProviderManifestValidationError
    ) {
        return { code: "REJECTED", output: { message: "The Repository artifact was refused." } };
    }
    return undefined;
};
