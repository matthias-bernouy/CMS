import { isResourceId, resourcePublisher } from "@bernouy/ulvia-sources/language/protocol";
import { isSha256Digest } from "@bernouy/binary-media";
import type {
    RepositoryArtifactEntry,
    RepositoryArtifactKind,
    RepositoryArtifactReference,
} from "repository/providers/sources/interfaces";
import { isCanonicalSemVer, isRepositoryIdentifier } from "@bernouy/ulvia-sources/language/compatibility";
import { isPlainRecord, isRepositoryCatalogueCursor } from "repository/repository-http/catalogueValues";

const CATALOGUE_TOKEN = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/u;
const DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/u;

export type ProviderCataloguePage = Readonly<{
    entries: readonly RepositoryArtifactEntry[];
    nextCursor?: string;
}>;

export function validProviderRepositoryId(id: string): boolean {
    return isRepositoryIdentifier(id);
}

export function validProviderReference(reference: RepositoryArtifactReference): boolean {
    return (
        isRepositoryIdentifier(reference.publisherId) &&
        isResourceId(reference.id) &&
        resourcePublisher(reference.id) === reference.publisherId &&
        isCanonicalSemVer(reference.version) &&
        isSha256Digest(reference.digest)
    );
}

export function parseProviderCataloguePage(
    data: unknown,
    repositoryId: string,
    kind: RepositoryArtifactKind,
): ProviderCataloguePage {
    if (
        !isPlainRecord(data) ||
        Object.keys(data).some((key) => key !== "releases" && key !== "nextCursor") ||
        (data.nextCursor !== undefined && !isRepositoryCatalogueCursor(data.nextCursor))
    ) {
        throw new TypeError("Invalid provider repository catalogue");
    }
    const releases = data.releases;
    if (!Array.isArray(releases) || releases.length > 256) {
        throw new TypeError("Invalid provider repository catalogue");
    }
    const idKey = kind === "contract" ? "contractId" : "providerId";
    const allowed = new Set([
        "publisherId",
        idKey,
        "version",
        "digest",
        "name",
        "description",
        "icon",
        "categories",
        "publishedAt",
        "links",
    ]);
    const entries = releases.map((value) => {
        if (!isPlainRecord(value) || Object.keys(value).some((key) => !allowed.has(key))) {
            throw new TypeError("Invalid provider repository entry");
        }
        const item = value;
        const id = item[idKey];
        if (
            typeof item.publisherId !== "string" ||
            !isRepositoryIdentifier(item.publisherId) ||
            typeof id !== "string" ||
            !isResourceId(id) ||
            resourcePublisher(id) !== item.publisherId ||
            typeof item.version !== "string" ||
            !isCanonicalSemVer(item.version) ||
            typeof item.digest !== "string" ||
            !isSha256Digest(item.digest) ||
            typeof item.name !== "string" ||
            item.name.length === 0 ||
            item.name.length > 128 ||
            (item.description !== undefined &&
                (typeof item.description !== "string" || item.description.length > 4096)) ||
            (item.icon !== undefined &&
                (typeof item.icon !== "string" || !CATALOGUE_TOKEN.test(item.icon) || item.icon.length > 32)) ||
            !validCategories(item.categories) ||
            (item.publishedAt !== undefined && !validDateTime(item.publishedAt)) ||
            !validLinks(item.links)
        ) {
            throw new TypeError("Invalid provider repository entry identity");
        }
        return {
            repositoryId,
            kind,
            publisherId: item.publisherId,
            id,
            version: item.version,
            digest: item.digest,
            name: item.name,
            ...(typeof item.description === "string" ? { description: item.description } : {}),
            ...(typeof item.icon === "string" ? { icon: item.icon } : {}),
            ...(Array.isArray(item.categories) ? { categories: item.categories as string[] } : {}),
            ...(typeof item.publishedAt === "string" ? { publishedAt: item.publishedAt } : {}),
            ...(item.links ? { links: item.links as RepositoryArtifactEntry["links"] } : {}),
        };
    });
    const coordinates = entries.map((entry) => `${entry.publisherId}\0${entry.id}\0${entry.version}`);
    if (new Set(coordinates).size !== coordinates.length) {
        throw new TypeError("Duplicate provider repository release coordinates");
    }
    return { entries, ...(typeof data.nextCursor === "string" ? { nextCursor: data.nextCursor } : {}) };
}

function validLinks(value: unknown): boolean {
    if (value === undefined) {
        return true;
    }
    if (!isPlainRecord(value)) {
        return false;
    }
    const record = value;
    const allowed = ["website", "setup", "documentation", "support"];
    const keys = Object.keys(record);
    return (
        keys.length > 0 &&
        keys.every((key) => allowed.includes(key)) &&
        keys.every((key) => {
            if (typeof record[key] !== "string" || record[key].length > 2048) {
                return false;
            }
            try {
                const url = new URL(record[key]);
                const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
                return (
                    (url.protocol === "https:" || (url.protocol === "http:" && loopback)) &&
                    !url.username &&
                    !url.password
                );
            } catch {
                return false;
            }
        })
    );
}

function validCategories(value: unknown): boolean {
    if (value === undefined) {
        return true;
    }
    return (
        Array.isArray(value) &&
        value.length > 0 &&
        value.length <= 6 &&
        value.every(
            (category) => typeof category === "string" && category.length <= 32 && CATALOGUE_TOKEN.test(category),
        ) &&
        new Set(value).size === value.length
    );
}

function validDateTime(value: unknown): value is string {
    if (typeof value !== "string" || value.length > 64 || !DATE_TIME.test(value)) {
        return false;
    }
    const timestamp = Date.parse(value);
    return Number.isFinite(timestamp) && value.includes("T");
}
