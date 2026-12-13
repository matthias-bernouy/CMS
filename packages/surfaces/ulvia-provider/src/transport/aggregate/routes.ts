import { compileProviderRoutes as compileGenericRoutes } from "@bernouy/cms-gateway/provider/server";
import type { ResolvedContract } from "@bernouy/ulvia-sources/language";
/** The aggregate surface deliberately mounts official contracts; native Sources use their exact SDK runtime. */
export function compileProviderRoutes(releases: readonly ResolvedContract[]) {
    if (
        !releases.length ||
        releases.some(
            ({ release }) =>
                !release.contractId.startsWith("ulvia/cms.") &&
                release.contractId !== "ulvia/provider.connections" &&
                release.contractId !== "ulvia/provider.routing" &&
                release.contractId !== "ulvia/provider.tls" &&
                release.contractId !== "ulvia/cluster.logs" &&
                release.contractId !== "ulvia/agents.operator" &&
                release.contractId !== "ulvia/repository" &&
                !["ulvia/agents", "ulvia/sandbox", "ulvia/llm"].includes(release.contractId),
        )
    ) {
        throw new TypeError("Ulvia Provider only accepts official CMS, Repository and host contracts.");
    }
    return compileGenericRoutes(releases);
}

export type { HttpBoundCapability } from "@bernouy/cms-gateway/provider/server";
