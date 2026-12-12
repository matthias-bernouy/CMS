import { admitContractRelease } from "@bernouy/ulvia-sources/language";
import type { AdmittedContractRelease } from "@bernouy/ulvia-sources/language";
import { readHistoricalContracts } from "./archive";

const transitions = [
    { contractId: "ulvia/cms.access", source: "1.2.0", version: "1.3.0" },
    { contractId: "ulvia/cms.authoring", source: "1.8.0", version: "1.9.0" },
    { contractId: "ulvia/cms.content", source: "1.4.0", version: "1.5.0" },
    { contractId: "ulvia/cms.email-templates", source: "1.0.0", version: "1.1.0" },
    { contractId: "ulvia/cms.files", source: "1.0.0", version: "1.1.0" },
    { contractId: "ulvia/cms.forms", source: "2.0.0", version: "2.1.0" },
    { contractId: "ulvia/cms.hosting", source: "1.2.0", version: "1.3.0" },
    { contractId: "ulvia/cms.installations", source: "1.9.0", version: "1.10.0" },
    { contractId: "ulvia/cms.observability", source: "1.0.0", version: "1.1.0" },
] as const;

/** Catalogue-only retirement declarations never become executable implementation claims. */
export async function prepareOfficialRetirements(current: readonly AdmittedContractRelease[]) {
    const history = await readHistoricalContracts();
    return Promise.all(
        transitions.map(async (transition) => {
            const source = history.find(
                ({ release }) => release.contractId === transition.contractId && release.version === transition.source,
            );
            const target = current.find(({ release }) => release.contractId === transition.contractId);
            if (!source || !target) {
                throw new Error(`Missing official retirement source or target: ${transition.contractId}`);
            }
            const retained = new Set(target.release.capabilities.map(({ id }) => id));
            const targetCapabilities = new Map(
                target.release.capabilities.map((capability) => [capability.id, capability]),
            );
            const { documentation: _documentation, ...release } = source.release;
            return admitContractRelease({
                ...release,
                version: transition.version,
                capabilities: release.capabilities.map(({ docs: _docs, ...capability }) => ({
                    ...capability,
                    bindings: capability.bindings.map((binding) => ({
                        ...binding,
                        ...(!targetCapabilities.get(capability.id)?.bindings.some(({ id }) => id === binding.id)
                            ? {
                                  deprecation: {
                                      retirement: true as const,
                                      reason: "The next major system release withdraws this transport exposure; use the retained HTTP binding.",
                                  },
                              }
                            : {}),
                    })),
                    ...(!retained.has(capability.id)
                        ? {
                              deprecation: {
                                  retirement: true,
                                  reason: "The next major system release retires the dedicated agent connection protocol; use native HTTP capabilities with the SDK.",
                              },
                          }
                        : {}),
                })),
            });
        }),
    );
}
