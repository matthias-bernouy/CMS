import { DEFAULT_RELEASE_LIMITS } from "@bernouy/ulvia-sources/language";
import type { AdmittedContractRelease } from "@bernouy/ulvia-sources/language";
import { verifyEvolution } from "@bernouy/ulvia-sources/language/validation";
import { readHistoricalContracts } from "@bernouy/ulvia-provider/build";

/** Validate against historical stable releases before producing any distribution artifacts. */
export async function assertOfficialEvolution(
    candidates: readonly AdmittedContractRelease[],
    historical?: readonly AdmittedContractRelease[],
) {
    const history = historical ?? (await readHistoricalContracts());
    const staged = history.map((admission) => ({ admission, publishedAt: new Date(0).toISOString() }));
    for (const candidate of candidates) {
        const existing = staged.filter(
            ({ admission }) =>
                admission.release.contractId === candidate.release.contractId &&
                admission.release.version === candidate.release.version,
        );
        if (existing.length) {
            if (!existing.some(({ admission }) => admission.digest === candidate.digest)) {
                throw new Error(
                    `Official release changed immutable bytes: ${candidate.release.contractId}@${candidate.release.version}`,
                );
            }
            continue;
        }
        try {
            verifyEvolution(candidate.release, staged, DEFAULT_RELEASE_LIMITS);
        } catch (cause) {
            throw new Error(
                `Official release evolution refused: ${candidate.release.contractId}@${candidate.release.version}`,
                { cause },
            );
        }
        staged.push({ admission: candidate, publishedAt: new Date(0).toISOString() });
    }
}
