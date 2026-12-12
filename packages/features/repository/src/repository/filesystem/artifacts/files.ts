import { isResourceId, resourcePublisher, resourceName } from "@bernouy/ulvia-sources/language/protocol";
import { documentationPath } from "@bernouy/ulvia-sources/language/documentation";
import { RepositoryRequestError } from "../../core/errors";
import { createHash } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { stat, lstat } from "node:fs/promises";
import { ensureDurableDirectory } from "../core/durable";
import { listDirectories, writeImmutableFile } from "../core/immutableFiles";
import { isRepositoryIdentifier } from "@bernouy/ulvia-sources/language/compatibility";

export type ArtifactType = "contracts" | "providers" | "workflows" | "sources";
export type StoredArtifact = {
    publisherId: string;
    id: string;
    version: string;
    bytes: Buffer;
    publishedAt: string;
};
export type LocalFixtureAsset = { id: string; bytes: Uint8Array | Blob };

/** Immutable files for locally published contract and provider artifacts. */
export class LocalArtifactFiles {
    constructor(private readonly root: string) {}

    async store(
        type: ArtifactType,
        publisherId: string,
        id: string,
        version: string,
        canonicalJson: string,
        fixtures: readonly LocalFixtureAsset[] = [],
    ): Promise<boolean> {
        const path = this.path(type, publisherId, id, version);
        const existing = await this.get(type, publisherId, id, version);
        if (existing) {
            return sameBytes(existing, canonicalJson, type, id, version);
        }
        const directory = join(this.root, type, publisherId, resourceName(id));
        await ensureDurableDirectory(directory, this.root);
        if (fixtures.length) {
            const fixtureRoot = join(
                this.root,
                "assets",
                type === "sources" ? "sources" : "contracts",
                releaseHash(canonicalJson),
            );
            await ensureDurableDirectory(fixtureRoot, this.root);
            for (const fixture of fixtures) {
                if (!validAssetId(fixture.id)) {
                    throw new Error("Invalid fixture asset ID");
                }
                const path = join(fixtureRoot, fixture.id);
                await ensureDurableDirectory(dirname(path), fixtureRoot);
                await writeImmutableFile(
                    path,
                    fixture.bytes,
                    `Immutable artifact file already has different content: ${path}`,
                );
            }
        }
        await writeImmutableFile(
            path,
            Buffer.from(canonicalJson),
            `Immutable artifact file already has different content: ${path}`,
        );
        return true;
    }

    async fixture(
        canonicalJson: string,
        assetId: string,
        type: "contracts" | "sources" = "contracts",
        expectedBytes?: number,
    ): Promise<Buffer> {
        if (!validAssetId(assetId)) {
            throw new Error("Invalid fixture asset ID");
        }
        const path = join(this.root, "assets", type, releaseHash(canonicalJson), assetId);
        if (expectedBytes !== undefined) {
            const metadata = await lstat(path);
            if (!metadata.isFile() || metadata.size !== expectedBytes) {
                throw new TypeError("Source asset size or file kind mismatch");
            }
        }
        return readFile(path);
    }

    fixtureBlob(canonicalJson: string, assetId: string, type: "contracts" | "sources" = "contracts"): Bun.BunFile {
        if (!validAssetId(assetId)) {
            throw new Error("Invalid fixture asset ID");
        }
        return Bun.file(join(this.root, "assets", type, releaseHash(canonicalJson), assetId));
    }

    async get(type: ArtifactType, publisherId: string, id: string, version: string): Promise<Buffer | null> {
        if (
            !isRepositoryIdentifier(publisherId) ||
            !isResourceId(id) ||
            resourcePublisher(id) !== publisherId ||
            !VERSION.test(version)
        ) {
            return null;
        }
        if (type === "sources") {
            const metadata = await lstat(this.path(type, publisherId, id, version)).catch(
                (error: NodeJS.ErrnoException) => {
                    if (error.code === "ENOENT") {
                        return null;
                    }
                    throw error;
                },
            );
            if (!metadata) {
                return null;
            }
            if (!metadata.isFile() || metadata.size > 8 * 1024 * 1024) {
                throw new TypeError("Invalid source artifact file or size");
            }
        }
        return readFile(this.path(type, publisherId, id, version)).catch((error: NodeJS.ErrnoException) => {
            if (error.code === "ENOENT") {
                return null;
            }
            throw error;
        });
    }

    async list(type: ArtifactType): Promise<StoredArtifact[]> {
        const artifacts: StoredArtifact[] = [];
        for (const publisherId of await listDirectories(join(this.root, type))) {
            for (const name of await listDirectories(join(this.root, type, publisherId))) {
                const id = `${publisherId}/${name}`;
                const folder = join(this.root, type, publisherId, name);
                for (const file of await readdir(folder, { withFileTypes: true })) {
                    if (!file.isFile() || !file.name.endsWith(".json")) {
                        continue;
                    }
                    const version = file.name.slice(0, -5);
                    const bytes = await this.get(type, publisherId, id, version);
                    if (!bytes) {
                        throw new Error(`Invalid local ${type} coordinate: ${publisherId}/${id}/${version}`);
                    }
                    const publishedAt = (await stat(this.path(type, publisherId, id, version))).mtime.toISOString();
                    artifacts.push({ publisherId, id, version, bytes, publishedAt });
                }
            }
        }
        return artifacts;
    }

    private path(type: ArtifactType, publisherId: string, id: string, version: string): string {
        if (resourcePublisher(id) !== publisherId || !isRepositoryIdentifier(publisherId) || !VERSION.test(version)) {
            throw new RepositoryRequestError("REJECTED", "Invalid resource coordinate");
        }
        return join(this.root, type, publisherId, resourceName(id), `${version}.json`);
    }
}

const ASSET_IDENTIFIER = /^[a-z][a-z0-9]*(?:[.-][a-z0-9]+)*$/u;
const VERSION = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/u;

function releaseHash(canonicalJson: string): string {
    return createHash("sha256").update(canonicalJson).digest("hex");
}

function sameBytes(existing: Buffer, candidate: string, type: string, id: string, version: string): false {
    if (existing.toString("utf8") !== candidate) {
        throw new RepositoryRequestError("REJECTED", `${type} ${id}@${version} already exists with different content`);
    }
    return false;
}

function validAssetId(id: string): boolean {
    if (ASSET_IDENTIFIER.test(id)) {
        return true;
    }
    if (!id.startsWith("docs/")) {
        return false;
    }
    try {
        documentationPath(id.slice(5));
        return true;
    } catch {
        return false;
    }
}
