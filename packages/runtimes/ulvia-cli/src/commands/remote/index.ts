import { withRepositoryWriteLock } from "@bernouy/repository/repository/filesystem";
import { RemoteRepositoryClient } from "@bernouy/repository/repository/publication";
import { formatCoordinate, parseRemoteArguments, remoteUsage, type RemoteAction } from "./arguments";
import { RemoteAssetFileSink } from "./assetSink";
import { storeLocal } from "./storage";
import { pushCommand } from "./push";

export async function remoteCommand(
    action: RemoteAction,
    args: readonly string[],
    repositoryRoot: string,
    environment: Record<string, string | undefined>,
    log: (message: string) => void,
): Promise<void> {
    if (args.length === 1 && ["--help", "-h"].includes(args[0]!)) {
        log(remoteUsage(action));
        return;
    }
    const { selection, repositoryUrl } = parseRemoteArguments(action, args, environment);
    if (action === "push") {
        await pushCommand(selection, repositoryUrl, repositoryRoot, environment, log);
        return;
    }
    if (selection.mode !== "one" || !selection.kind) {
        throw new Error(remoteUsage(action));
    }
    const coordinate = {
        kind: selection.kind,
        publisherId: selection.publisherId,
        id: selection.id,
        version: selection.version,
    };
    const client = new RemoteRepositoryClient(repositoryUrl);
    const sink = new RemoteAssetFileSink(repositoryRoot);
    let added: boolean;
    let digest: string;
    try {
        const remote = await client.pull(coordinate, sink);
        digest = remote.expectedDigest;
        added = await withRepositoryWriteLock(repositoryRoot, () => storeLocal(repositoryRoot, remote));
    } finally {
        await sink.complete();
    }
    log(`${added ? "+" : "="} ${formatCoordinate(coordinate)} (${digest})`);
}
