import { resolveContract } from "@bernouy/ulvia-sources/language";
import type { AdmittedContractRelease } from "@bernouy/ulvia-sources/language";
import type { SourceReleaseReader } from "ulvia-sources/interfaces/SourceAdmission";
import { sourceExecutionProjection } from "../projections";

export async function verifySourceLineage(api: AdmittedContractRelease, sources: SourceReleaseReader): Promise<void> {
    const known = new Map<string, AdmittedContractRelease>([[api.release.contractId, api]]);
    async function get(id: string, version: string) {
        let admission = known.get(id);
        if (!admission || admission.release.version !== version) {
            const source = await sources.get(id, version);
            admission = source ? sourceExecutionProjection(source).api : undefined;
            if (admission) {
                known.set(id, admission);
            }
        }
        return admission ? { admission, publishedAt: "1970-01-01T00:00:00Z" } : null;
    }
    await resolveContract(
        {
            get,
            findByDigest: async (digest) => {
                const admission = [...known.values()].find((entry) => entry.digest === digest);
                return admission ? { admission, publishedAt: "1970-01-01T00:00:00Z" } : null;
            },
            list: async () =>
                [...known.values()].map((admission) => ({ admission, publishedAt: "1970-01-01T00:00:00Z" })),
        },
        api,
    );
}
