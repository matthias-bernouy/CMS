import type { RepositoryCapabilityPorts, CollectionArchiveMutation, CollectionArchiveQuery } from "./interfaces";
import { repositoryAccount } from "./account";
import { RepositoryRequestError } from "../core/errors";

/** All administration is fenced by current namespace ownership, including reads. */
export function repositoryCollectionArchives(ports: RepositoryCapabilityPorts) {
    const lifecycle = () => {
        if (!ports.collectionLifecycle) {
            throw new RepositoryRequestError("NOT_FOUND");
        }
        return ports.collectionLifecycle;
    };
    return {
        get: (input: CollectionArchiveQuery, accountId?: string) =>
            ports.namespaces.execute(repositoryAccount(accountId), input.publisherId, input.namespaceRevision, () =>
                lifecycle().get(input),
            ),
        change: (input: CollectionArchiveMutation, archive: boolean, accountId?: string) =>
            ports.namespaces.execute(repositoryAccount(accountId), input.publisherId, input.namespaceRevision, () =>
                lifecycle().change(input, archive),
            ),
    };
}
