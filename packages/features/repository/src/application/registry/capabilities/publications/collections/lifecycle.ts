import { defineCapability } from "repository/application/registry/capabilities/define";
import { namespaceClaimErrors as errors } from "repository/application/registry/schemas/errors";
import { RepositoryRequestError } from "repository/repository/core/errors";
import {
    collectionArchiveMutation,
    collectionArchiveOutput,
    collectionArchiveQuery,
    collectionArchiveReason,
    collectionArchiveVersion,
} from "repository/application/registry/schemas/publications/collections/lifecycle";

const response = {
    successStatuses: [200],
    contentTypes: ["application/json"],
    errorStatuses: { REJECTED: 409, NOT_FOUND: 404, CORE_UNAVAILABLE: 503, ACTOR_UNAVAILABLE: 403 },
} as const;
const common = {
    access: "authenticated",
    errors,
    output: collectionArchiveOutput,
    docs: ["collection-lifecycle.md"],
} as const;

function mutation<const Id extends string>(id: Id, version: boolean, archive: boolean) {
    const input = collectionArchiveMutation.extend({
        ...(version ? { version: collectionArchiveVersion } : {}),
        ...(archive ? { reason: collectionArchiveReason } : {}),
    });
    return defineCapability({
        ...common,
        id,
        description: `${archive ? "Archive" : "Restore"} ${version ? "one collection version" : "an entire collection"} under current namespace ownership.`,
        behavior: { effect: "command", execution: "sync", idempotency: "none", sensitive: true },
        input,
        bindings: [
            {
                id: "http",
                transport: "http",
                method: "POST",
                path: `/v1/collections/${id}`,
                input: { body: true },
                response,
            },
        ],
        execute: async ({ input, context, services }) => {
            if (!services.repository.archives) {
                throw new RepositoryRequestError("NOT_FOUND");
            }
            return services.repository.archives.change(
                {
                    publisherId: input.publisherId,
                    collectionId: input.collectionId,
                    expectedRevision: input.expectedRevision,
                    namespaceRevision: input.namespaceRevision,
                    ...(version ? { version: collectionArchiveVersion.parse(input.version) } : {}),
                    ...(archive ? { reason: collectionArchiveReason.parse(input.reason) } : {}),
                },
                archive,
                await services.resolveRepositoryAccount(context),
            );
        },
    });
}
export const archiveCollectionVersion = mutation("archive-collection-version", true, true);
export const restoreCollectionVersion = mutation("restore-collection-version", true, false);
export const archiveCollection = mutation("archive-collection", false, true);
export const restoreCollection = mutation("restore-collection", false, false);
export const getCollectionArchiveState = defineCapability({
    ...common,
    id: "get-collection-archive-state",
    description:
        "Read owned collection archive state, deletion deadlines and purge blockers with revision-bound pagination.",
    behavior: { effect: "query", execution: "sync", sensitive: true },
    input: collectionArchiveQuery,
    bindings: [
        {
            id: "http",
            transport: "http",
            method: "QUERY",
            path: "/v1/collections/archive-state",
            input: { body: true },
            response,
        },
    ],
    execute: async ({ input, context, services }) => {
        if (!services.repository.archives) {
            throw new RepositoryRequestError("NOT_FOUND");
        }
        return services.repository.archives.get(input, await services.resolveRepositoryAccount(context));
    },
});
