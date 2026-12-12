import { verifySourceReleaseGraphJson } from "@bernouy/ulvia-sources";
import type { AdmittedSourceRelease, SourceReference } from "@bernouy/ulvia-sources";
import { isResourceId, parseStrictJson } from "@bernouy/ulvia-sources/language/protocol";
import { isCanonicalSemVer } from "@bernouy/ulvia-sources/language/compatibility";
import { catalogueListOutputSchema } from "repository/application/registry/schemas/catalogue/listing";
import { resourceReference } from "repository/repository/search/core/input";
import type { CollectionPublisher } from "../../CollectionAuthoring";
import { dependencyReader, AuthoringDependencyError } from "./transport";

/** Read-only, request-local native evidence; parent pins never imply installation. */
export function preparationSources(publisher: CollectionPublisher) {
    const read = dependencyReader(publisher);
    const bodies = new Map<string, { digest: string; bytes: Promise<Uint8Array> }>();
    const admissions = new Map<string, Promise<AdmittedSourceRelease>>();
    const queries = new Map<string, Promise<readonly AdmittedSourceRelease[]>>();
    const body = (pin: SourceReference) => {
        if (
            !isResourceId(pin.sourceId) ||
            !isCanonicalSemVer(pin.version) ||
            !/^sha256:[a-f0-9]{64}$/u.test(pin.digest)
        ) {
            throw new TypeError("Invalid preparation Source pin");
        }
        const key = `${pin.sourceId}\0${pin.version}`;
        const cached = bodies.get(key);
        if (cached) {
            if (cached.digest !== pin.digest) {
                throw new AuthoringDependencyError();
            }
            return cached.bytes;
        }
        if (bodies.size >= 64) {
            throw new Error("Preparation exceeds 64 Source releases including ancestors");
        }
        const path = `v1/releases/source/${[pin.sourceId.split("/")[0]!, pin.sourceId, pin.version].map(encodeURIComponent).join("/")}`;
        const bytes = read(path, { maxBytes: 1024 * 1024 });
        bodies.set(key, { digest: pin.digest, bytes });
        return bytes;
    };
    function pinned(pin: SourceReference): Promise<AdmittedSourceRelease> {
        const key = `${pin.sourceId}\0${pin.version}\0${pin.digest}`;
        let pending = admissions.get(key);
        if (!pending) {
            const bytes = body(pin);
            pending = bytes.then((value) => verifySourceReleaseGraphJson(value, pin.digest, body));
            admissions.set(key, pending);
        }
        return pending;
    }
    function list(id: string, version?: string): Promise<readonly AdmittedSourceRelease[]> {
        if (!isResourceId(id) || (version !== undefined && !isCanonicalSemVer(version))) {
            throw new TypeError("Invalid preparation Source coordinate");
        }
        const key = `${id}\0${version ?? ""}`;
        let pending = queries.get(key);
        if (!pending) {
            if (queries.size >= 64) {
                throw new Error("Preparation exceeds 64 Source lookups");
            }
            pending = (async () => {
                const bytes = await read("v1/catalogue", {
                    query: { kind: "source", id, ...(version ? { version } : {}), limit: 64, channel: "all" },
                    maxBytes: 1024 * 1024,
                });
                const page = catalogueListOutputSchema.parse(parseStrictJson(bytes, 1024 * 1024, 32));
                if (page.releases.length > 64 || page.nextCursor) {
                    throw new Error("Preparation requires at most 64 published versions per Source");
                }
                const coordinates = new Set<string>();
                const references = page.releases.map((row) => {
                    const { metadata: _metadata, ...coordinate } = row;
                    const ref = resourceReference(coordinate);
                    if (ref.kind !== "source" || ref.id !== id || (version && ref.version !== version)) {
                        throw new AuthoringDependencyError();
                    }
                    if (coordinates.has(ref.version)) {
                        throw new AuthoringDependencyError();
                    }
                    coordinates.add(ref.version);
                    return ref;
                });
                return Promise.all(
                    references.map(async (ref) => {
                        const pin = {
                            sourceId: ref.id,
                            version: ref.version,
                            digest: ref.digest as SourceReference["digest"],
                        };
                        const source = await pinned(pin);
                        if (
                            source.release.sourceId !== ref.id ||
                            source.release.version !== ref.version ||
                            source.release.publisherId !== ref.publisherId
                        ) {
                            throw new AuthoringDependencyError();
                        }
                        return source;
                    }),
                );
            })();
            queries.set(key, pending);
        }
        return pending;
    }
    return {
        list,
        async get(id: string, version: string) {
            return (await list(id, version))[0] ?? null;
        },
        pinned,
    };
}
