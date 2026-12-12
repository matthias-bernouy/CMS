import { PublicationPushError } from "./failure";
import { PushByteBudget } from "./budget";
import { RemoteRepositoryClient, type RemoteCoordinate } from "@bernouy/repository/repository/publication";
import { type RepositoryNamespaceCredential } from "@bernouy/repository/repository/namespaces";
import { formatCoordinate, type RemoteSelection } from "../arguments";
import { loadLocal, type LocalPushReads } from "../storage";
import { LocalCollectionRepository } from "@bernouy/repository/repository/filesystem";
import { inferLocalCoordinate } from "../selection";
import { allLocalCoordinates } from "../plan";
import { remoteRepositoryCredential } from "../../namespace/credentials";

export async function pushCommand(
    selection: RemoteSelection,
    url: string,
    root: string,
    environment: Record<string, string | undefined>,
    log: (message: string) => void,
): Promise<void> {
    const publication = await preparePush(selection, url, root, environment);
    await publication.publish(log);
}

/** Preflight is scoped to one invocation; remote writes still recheck current ownership. */
export async function preparePush(
    selection: RemoteSelection,
    url: string,
    root: string,
    environment: Record<string, string | undefined>,
) {
    // Immutable preflight evidence is scoped to this command, never cached invocation authority.
    const reads: LocalPushReads = {
        collections: new LocalCollectionRepository(root),
    };
    const coordinates: readonly RemoteCoordinate[] =
        selection.mode === "all"
            ? await allLocalCoordinates(root, reads.collections)
            : [
                  selection.kind
                      ? {
                            kind: selection.kind,
                            publisherId: selection.publisherId,
                            id: selection.id,
                            version: selection.version,
                        }
                      : await inferLocalCoordinate(root, selection, reads.collections),
              ];
    if (!coordinates.length) {
        throw new Error("No non-yanked local releases to push. Prepare resources with ulvia release first.");
    }
    const prepared: { coordinate: RemoteCoordinate; local: Awaited<ReturnType<typeof loadLocal>> }[] = [];
    const budget = new PushByteBudget();
    for (const coordinate of coordinates) {
        const local = await loadLocal(root, coordinate, reads);
        budget.reserve(
            local.envelope.canonicalJson,
            local.envelope.assets.map(({ bytes }) => ({
                byteLength: bytes instanceof Blob ? bytes.size : bytes.byteLength,
            })),
            local.envelope.kind === "collection" ? local.envelope.sourceJson : undefined,
        );
        prepared.push({ coordinate, local });
    }
    const credentials = new Map<string, RepositoryNamespaceCredential>();
    for (const namespace of new Set(coordinates.map((coordinate) => coordinate.publisherId))) {
        credentials.set(namespace, await remoteRepositoryCredential(url, namespace, environment));
    }
    return {
        url,
        coordinates,
        publish: async (log: (message: string) => void) => {
            await publishPrepared(prepared, url, credentials, log, selection.mode === "all");
        },
    };
}

type PreparedPush = { coordinate: RemoteCoordinate; local: Awaited<ReturnType<typeof loadLocal>> };
async function publishPrepared(
    prepared: readonly PreparedPush[],
    url: string,
    credentials: ReadonlyMap<string, RepositoryNamespaceCredential>,
    log: (message: string) => void,
    batch: boolean,
): Promise<void> {
    if (batch) {
        log(`Publishing ${prepared.length} local releases to ${url}.`);
    }
    let completed = 0;
    for (const { coordinate, local } of prepared) {
        try {
            const result = await new RemoteRepositoryClient(url, credentials.get(coordinate.publisherId)).push(
                local.envelope,
            );
            if (result.digest !== local.digest) {
                throw new Error("Remote repository returned a different publication digest");
            }
            completed++;
            log(`${result.added ? "+" : "="} ${formatCoordinate(coordinate)} (${result.digest})`);
        } catch (error) {
            throw new PublicationPushError(coordinate, url, completed, prepared.length, error);
        }
    }
    if (batch) {
        log(`Published ${completed} local releases.`);
    }
}
