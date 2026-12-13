import type { HttpBindingDefinition } from "@bernouy/ulvia-sources/language/bindings";
import { capabilityBindings, pathTemplatesOverlap } from "@bernouy/ulvia-sources/language/bindings";
import { effectiveLineageCapabilities } from "@bernouy/ulvia-sources/language";
import type { CapabilityDefinition, ResolvedContract } from "@bernouy/ulvia-sources/language";

export type HttpBoundCapability = CapabilityDefinition & {
    readonly binding: HttpBindingDefinition & { readonly id: string };
};

export type ProviderRoute = {
    readonly dispatchContractId?: string;
    readonly declaringContractId?: string;
    readonly contractId: string;
    readonly contractVersion: string;
    readonly capability: HttpBoundCapability;
    readonly match: (method: string, path: string) => Readonly<Record<string, string>> | null;
};

export function compileProviderRoutes(releases: readonly ResolvedContract[]): readonly ProviderRoute[] {
    const routes = releases.flatMap(({ release, capabilities }) =>
        capabilities.flatMap(({ definition: capability, owner }) => {
            return capabilityBindings(capability).flatMap((binding) =>
                binding.transport === "http"
                    ? [compileRoute(release.contractId, release.version, { ...capability, binding }, owner.contractId)]
                    : [],
            );
        }),
    );
    const aliases = new Map<string, ProviderRoute>();
    for (const contract of releases) {
        for (let ancestorIndex = 1; ancestorIndex < contract.lineage.length; ancestorIndex++) {
            const release = contract.lineage[ancestorIndex]!.release;
            if (
                releases.some(
                    (view) =>
                        view.release.contractId === release.contractId && view.release.version === release.version,
                )
            ) {
                continue;
            }
            const effective = effectiveLineageCapabilities(
                contract.lineage.slice(ancestorIndex).map((entry) => entry.release),
            );
            for (const capability of effective) {
                for (const binding of capabilityBindings(capability)) {
                    if (binding.transport !== "http") {
                        continue;
                    }
                    const key = `${release.contractId}@${release.version}/${capability.id}/${binding.id}`;
                    const previous = aliases.get(key);
                    if (previous && previous.dispatchContractId !== contract.release.contractId) {
                        throw new TypeError(
                            "Ambiguous inherited Provider route; mount the declaring contract explicitly",
                        );
                    }
                    aliases.set(key, {
                        ...compileRoute(
                            release.contractId,
                            release.version,
                            { ...capability, binding },
                            contract.capabilities.find(({ definition }) => definition.id === capability.id)!.owner
                                .contractId,
                        ),
                        dispatchContractId: contract.release.contractId,
                    });
                }
            }
        }
    }
    routes.push(...aliases.values());
    assertRoutesDoNotOverlap(routes);
    return Object.freeze(routes);
}

export function compileRoute(
    contractId: string,
    contractVersion: string,
    capability: HttpBoundCapability,
    declaringContractId: string,
): ProviderRoute {
    const names: string[] = [];
    const escaped = capability.binding.path.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
    const pattern = escaped.replace(/\\\{([A-Za-z][A-Za-z0-9_-]*)\\\}/gu, (_match, name: string) => {
        names.push(name);
        return "([^/]+)";
    });
    const expression = new RegExp(`^${pattern}$`, "u");
    return {
        contractId,
        declaringContractId,
        contractVersion,
        capability,
        match(method, path) {
            const automaticHead =
                method === "HEAD" && capability.binding.method === "GET" && capability.output.type === "binary";
            if (method !== capability.binding.method && !automaticHead) {
                return null;
            }
            const match = expression.exec(path);
            return match ? Object.fromEntries(names.map((name, index) => [name, match[index + 1]!])) : null;
        },
    };
}

function assertRoutesDoNotOverlap(routes: readonly ProviderRoute[]): void {
    for (let leftIndex = 0; leftIndex < routes.length; leftIndex += 1) {
        const left = routes[leftIndex]!;
        for (let rightIndex = leftIndex + 1; rightIndex < routes.length; rightIndex += 1) {
            const right = routes[rightIndex]!;
            if (
                left.contractId === right.contractId &&
                left.contractVersion === right.contractVersion &&
                left.capability.binding.method === right.capability.binding.method &&
                pathTemplatesOverlap(left.capability.binding.path, right.capability.binding.path)
            ) {
                throw new TypeError(
                    `Provider routes overlap: ${left.contractId}/${left.capability.id} and ${right.contractId}/${right.capability.id}.`,
                );
            }
        }
    }
}
