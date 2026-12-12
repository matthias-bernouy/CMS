import { sourceExecutionProjection } from "@bernouy/ulvia-sources/execution";
import type { AdmittedSourceRelease } from "@bernouy/ulvia-sources";
import type { CatalogueContractRelease } from "@bernouy/ulvia-sources/language/catalogue";
import type { ReleaseCatalogue } from "repository/exports/contracts/catalogue";
import type { CollectionPublisher } from "../../CollectionAuthoring";
import { preparationSources } from "./sources";

/** Request-local, read-only evidence: preparation never imports or installs dependencies. */
export function preparationCatalogue(base: ReleaseCatalogue, publisher: CollectionPublisher): ReleaseCatalogue {
    const sources = preparationSources(publisher);
    const seen = new Set<string>();
    const localLists = new Map<string, Promise<readonly CatalogueContractRelease[]>>();
    const exact = new Map<string, Promise<CatalogueContractRelease | null>>();
    const budget = (key: string) => {
        if (!seen.has(key) && seen.size >= 64) {
            throw new Error("Preparation exceeds 64 Source releases");
        }
        seen.add(key);
    };
    const records = new Map<string, CatalogueContractRelease>();
    const projecting = new Map<string, Promise<CatalogueContractRelease>>();
    const queries = new Map<string, Promise<CatalogueContractRelease[]>>();
    let status: ReturnType<CollectionPublisher["connectionStatus"]> | undefined;
    const connected = async () => (await (status ??= publisher.connectionStatus())).configured;
    function record(source: AdmittedSourceRelease): Promise<CatalogueContractRelease> {
        const key = `${source.release.sourceId}\0${source.release.version}`;
        let pending = projecting.get(key);
        if (!pending) {
            budget(key);
            pending = (async () => {
                const pin = source.release.extends;
                if (pin) {
                    await record(await sources.pinned(pin));
                }
                const result = Object.freeze({
                    admission: (await sourceExecutionProjection(source)).api,
                    publishedAt: source.release.publishedAt,
                });
                records.set(key, result);
                return result;
            })();
            projecting.set(key, pending);
        }
        return pending;
    }
    function listed(id: string, version?: string) {
        const key = `${id}\0${version ?? ""}`;
        let pending = queries.get(key);
        if (!pending) {
            if (queries.size >= 64) {
                throw new Error("Preparation exceeds 64 Source lookups");
            }
            pending = sources.list(id, version).then((releases) => Promise.all(releases.map(record)));
            queries.set(key, pending);
        }
        return pending;
    }
    const readOnly = async (): Promise<never> => {
        throw new Error("Preparation catalogue is read-only");
    };
    return {
        async get(id, version) {
            const key = `${id}\0${version}`;
            budget(key);
            const cached = records.get(key);
            if (cached) {
                return cached;
            }
            let pending = exact.get(key);
            if (!pending) {
                pending = (async () => {
                    const local = await base.get(id, version);
                    return local ?? ((await connected()) ? ((await listed(id, version))[0] ?? null) : null);
                })();
                exact.set(key, pending);
            }
            return pending;
        },
        async list(id) {
            if (!id) {
                throw new Error("Preparation requires an exact Source identifier");
            }
            if (await connected()) {
                return listed(id);
            }
            let pending = localLists.get(id);
            if (!pending) {
                if (localLists.size >= 64) {
                    throw new Error("Preparation exceeds 64 local Source lookups");
                }
                pending = base.list(id).then((local) => {
                    if (local.length > 64) {
                        throw new Error("Preparation exceeds 64 Source releases");
                    }
                    for (const record of local) {
                        budget(`${record.admission.release.contractId}\0${record.admission.release.version}`);
                    }
                    return local;
                });
                localLists.set(id, pending);
            }
            return pending;
        },
        async findByDigest(digest) {
            const cached = [...records.values(), ...(await Promise.all(exact.values()))];
            return cached.find((record) => record?.admission.digest === digest) ?? base.findByDigest(digest);
        },
        publish: readOnly,
        setDeprecation: readOnly,
        setYank: readOnly,
    };
}
