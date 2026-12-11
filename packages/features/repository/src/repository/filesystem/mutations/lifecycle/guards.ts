import type { CollectionCoordinate } from "./state";
import { effectiveArchive } from "./state";
import { CollectionLifecycleStorage } from "./storage";
import { RepositoryRequestError } from "repository/repository/core/errors";

export async function collectionArchive(root: string, input: CollectionCoordinate & { version: string }) {
    return effectiveArchive(await new CollectionLifecycleStorage(root).read(input), input.version);
}
export async function assertCollectionPublication(root: string, input: CollectionCoordinate & { version: string }) {
    const state = await new CollectionLifecycleStorage(root).read(input);
    if (state?.collection || state?.versions[input.version]) {
        throw new RepositoryRequestError("REJECTED", "Archived or deleted collection targets cannot be published");
    }
}
