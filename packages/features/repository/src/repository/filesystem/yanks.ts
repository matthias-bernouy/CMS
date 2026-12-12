import { RepositoryRequestError } from "../core/errors";
import { randomUUID } from "node:crypto";
import { readFile, rm } from "node:fs/promises";
import { dirname, join } from "node:path";

import type { RepositoryArtifactKind } from "repository/repository/publication/types";
import { durableRename, durableWriteFile, ensureDurableDirectory } from "repository/repository/filesystem/core/durable";
import { sha256Digest } from "@bernouy/binary-media";
import { isCanonicalSemVer } from "@bernouy/ulvia-sources/language/compatibility";
import { isResourceId, resourcePublisher, canonicalIJsonBytes } from "@bernouy/ulvia-sources/language/protocol";

export type { RepositoryArtifactKind } from "repository/repository/publication/types";
export type RepositoryYank = Readonly<{ reason: string; yankedAt: string }>;

type YankDocument = Readonly<{
    schema: "ulvia.repository-yanks.v1";
    entries: Readonly<Record<string, RepositoryYank>>;
    revisions?: Readonly<Record<string, number>>;
    mutations?: Readonly<Record<string, string>>;
}>;

export class LocalRepositoryYanks {
    constructor(private readonly root: string) {}

    async get(kind: RepositoryArtifactKind, publisherId: string, id: string, version: string) {
        return (await this.read()).entries[key(kind, publisherId, id, version)] ?? null;
    }

    async state(kind: RepositoryArtifactKind, publisherId: string, id: string, version: string) {
        const document = await this.read();
        const coordinate = key(kind, publisherId, id, version);
        return {
            revision: document.revisions?.[coordinate] ?? (document.entries[coordinate] ? 1 : 0),
            yank: document.entries[coordinate] ?? null,
        };
    }

    async entries(kind?: RepositoryArtifactKind | "contract" | "provider-manifest") {
        const entries = Object.entries((await this.read()).entries)
            .map(([coordinate, yank]) => ({ coordinate, yank }))
            .filter((entry) => !kind || entry.coordinate.startsWith(`${kind}\0`));
        return entries.sort((left, right) => left.coordinate.localeCompare(right.coordinate));
    }

    async set(
        kind: RepositoryArtifactKind,
        publisherId: string,
        id: string,
        version: string,
        reason: string | null,
        expectedRevision?: number,
    ): Promise<RepositoryYank | null> {
        if (!["source", "collection", "workflow"].includes(kind)) {
            throw new RepositoryRequestError("REJECTED", "Unsupported publication kind");
        }
        const document = await this.read();
        const entries = { ...document.entries };
        const coordinate = key(kind, publisherId, id, version);
        const revision = document.revisions?.[coordinate] ?? (entries[coordinate] ? 1 : 0);
        const mutation = await sha256Digest(
            canonicalIJsonBytes({ coordinate, reason, expectedRevision: expectedRevision ?? revision }),
        );
        if (expectedRevision !== undefined && expectedRevision !== revision) {
            if (document.mutations?.[coordinate] === mutation) {
                return entries[coordinate] ?? null;
            }
            throw new RepositoryRequestError("REJECTED", "Publication metadata revision is stale");
        }
        if ((entries[coordinate]?.reason ?? null) === reason) {
            return entries[coordinate] ?? null;
        }
        if (reason === null) {
            delete entries[coordinate];
        } else {
            const normalized = reason.trim();
            if (!normalized || normalized.length > 1_024) {
                throw new RepositoryRequestError("REJECTED", "Yank reason must contain between 1 and 1024 characters");
            }
            entries[coordinate] = Object.freeze({ reason: normalized, yankedAt: new Date().toISOString() });
        }
        await this.write({
            schema: "ulvia.repository-yanks.v1",
            entries,
            revisions: { ...document.revisions, [coordinate]: revision + 1 },
            mutations: { ...document.mutations, [coordinate]: mutation },
        });
        return entries[coordinate] ?? null;
    }

    private async read(): Promise<YankDocument> {
        const bytes = await readFile(this.path(), "utf8").catch((error: NodeJS.ErrnoException) => {
            if (error.code === "ENOENT") {
                return null;
            }
            throw error;
        });
        if (bytes === null) {
            return { schema: "ulvia.repository-yanks.v1", entries: {} };
        }
        const value = JSON.parse(bytes) as Partial<YankDocument>;
        if (
            value.schema !== "ulvia.repository-yanks.v1" ||
            !validEntries(value.entries) ||
            (value.revisions !== undefined &&
                !validMetadata(value.revisions, (item) => Number.isSafeInteger(item) && (item as number) >= 0)) ||
            (value.mutations !== undefined &&
                !validMetadata(
                    value.mutations,
                    (item) => typeof item === "string" && /^sha256:[0-9a-f]{64}$/u.test(item),
                ))
        ) {
            throw new Error("Invalid repository yank metadata");
        }
        return value as YankDocument;
    }

    private async write(document: YankDocument): Promise<void> {
        const path = this.path();
        await ensureDurableDirectory(dirname(path), this.root);
        const temporary = `${path}.${randomUUID()}.tmp`;
        await durableWriteFile(temporary, `${JSON.stringify(document, null, 2)}\n`, { flag: "wx", mode: 0o600 });
        try {
            await durableRename(temporary, path);
        } finally {
            await rm(temporary, { force: true });
        }
    }

    private path(): string {
        return join(this.root, "metadata", "yanks.json");
    }
}

function validMetadata(value: unknown, validate: (item: unknown) => boolean): boolean {
    return (
        value !== null &&
        typeof value === "object" &&
        !Array.isArray(value) &&
        Object.entries(value).every(([coordinate, item]) => validCoordinate(coordinate) && validate(item))
    );
}

function key(kind: RepositoryArtifactKind, publisherId: string, id: string, version: string): string {
    const coordinate = `${kind}\0${publisherId}\0${id}\0${version}`;
    if (!validCoordinate(coordinate)) {
        throw new RepositoryRequestError("REJECTED", "Invalid publication identity");
    }
    return coordinate;
}

function validEntries(value: unknown): value is Record<string, RepositoryYank> {
    return (
        value !== null &&
        typeof value === "object" &&
        !Array.isArray(value) &&
        Object.entries(value).every(
            ([coordinate, yank]) =>
                validCoordinate(coordinate) &&
                yank !== null &&
                typeof yank === "object" &&
                !Array.isArray(yank) &&
                Object.keys(yank).every((key) => key === "reason" || key === "yankedAt") &&
                typeof (yank as RepositoryYank).reason === "string" &&
                (yank as RepositoryYank).reason.length > 0 &&
                (yank as RepositoryYank).reason.length <= 1_024 &&
                typeof (yank as RepositoryYank).yankedAt === "string" &&
                Number.isFinite(Date.parse((yank as RepositoryYank).yankedAt)),
        )
    );
}

function validCoordinate(value: string): boolean {
    const [kind, publisher, id, version, extra] = value.split("\0");
    return (
        extra === undefined &&
        ["collection", "source", "contract", "provider-manifest", "workflow"].includes(kind!) &&
        isResourceId(id) &&
        resourcePublisher(id) === publisher &&
        isCanonicalSemVer(version)
    );
}
