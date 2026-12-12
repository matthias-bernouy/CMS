import type { ContractReleaseReader, CatalogueContractRelease } from "@bernouy/ulvia-sources/language/catalogue";
import type { ReleaseCatalogue } from "repository/contracts/interfaces/ReleaseCatalogue";

/** Combine published and installed Source views without consulting a legacy contract store. */
export function sourceApiReadThrough(primary: ReleaseCatalogue, fallback?: ContractReleaseReader): ReleaseCatalogue {
    if (!fallback) {
        return primary;
    }
    function agree(a: CatalogueContractRelease | null, b: CatalogueContractRelease | null) {
        if (
            a &&
            b &&
            (a.admission.digest !== b.admission.digest || a.admission.canonicalJson !== b.admission.canonicalJson)
        ) {
            throw new TypeError("Conflicting Source API witnesses at one coordinate");
        }
        return a ?? b;
    }
    return {
        async revision() {
            // A missing revision must disable caching, rather than invent a stable token.
            if (!primary.revision || !fallback.revision) {
                return crypto.randomUUID();
            }
            return JSON.stringify(await Promise.all([primary.revision(), fallback.revision()]));
        },
        async get(id, version) {
            const [a, b] = await Promise.all([primary.get(id, version), fallback.get(id, version)]);
            return agree(a, b);
        },
        async findByDigest(digest) {
            const [a, b] = await Promise.all([primary.findByDigest(digest), fallback.findByDigest(digest)]);
            return agree(a, b);
        },
        async list(id) {
            const [a, b] = await Promise.all([primary.list(id), fallback.list(id)]);
            if (a.length + b.length > 8192) {
                throw new TypeError("Combined Source API inventory exceeds its bound");
            }
            const records = new Map(
                b.map((record) => [
                    `${record.admission.release.contractId}@${record.admission.release.version}`,
                    record,
                ]),
            );
            for (const record of a) {
                const key = `${record.admission.release.contractId}@${record.admission.release.version}`;
                records.set(key, agree(record, records.get(key) ?? null)!);
            }
            return [...records.values()];
        },
        async readDocumentation(digest, path) {
            const owner = (await primary.findByDigest(digest)) ? primary : fallback;
            return owner.readDocumentation ? owner.readDocumentation(digest, path) : null;
        },
        publish: (admission) => primary.publish(admission),
        setYank: (id, version, yank) => primary.setYank(id, version, yank),
        setDeprecation: (id, version, value) => primary.setDeprecation(id, version, value),
    };
}
