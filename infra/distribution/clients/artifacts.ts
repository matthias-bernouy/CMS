import { lstat, readdir } from "node:fs/promises";
import { join } from "node:path";
import { fileHash } from "../files";
import { isReleaseVersion } from "../options";

export type ClientArtifacts = {
    sdk: { package: string; version: string; archive: string; sha256: string };
    plugins: readonly { name: string; version: string; archive: string; sha256: string }[];
};

/** Only the named, immutable release archives are publication inputs. */
export async function readClientArtifacts(root: string, version: string): Promise<ClientArtifacts> {
    if (!isReleaseVersion(version)) {
        throw new Error("Invalid client release version");
    }
    const sdk = `cyaxis-ulvia-sdk-${version}.tgz`;
    const plugin = `ulvia-sdk-${version}.tar.gz`;
    async function hash(directory: string, archive: string) {
        const path = join(root, directory);
        const metadata = await lstat(path);
        if (!metadata.isDirectory() || metadata.isSymbolicLink()) {
            throw new Error("Client artifacts require real release directories");
        }
        const entries = await readdir(path);
        if (entries.length !== 1 || entries[0] !== archive) {
            throw new Error("Client artifacts require exact archives in real release directories");
        }
        return fileHash(join(path, archive));
    }
    return {
        sdk: { package: "@cyaxis/ulvia-sdk", version, archive: sdk, sha256: await hash("sdk", sdk) },
        plugins: [{ name: "ulvia-sdk", version, archive: plugin, sha256: await hash("plugins", plugin) }],
    };
}
