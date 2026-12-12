import type { ProviderRuntimeReport } from "@bernouy/ulvia-sources/execution/installations";
import { createHash } from "node:crypto";
import { canonicalizeIJson } from "@bernouy/ulvia-sources/language/protocol";
import type { ProviderManifestDigest } from "@bernouy/ulvia-sources/execution";
import type { ReleaseDigest } from "@bernouy/ulvia-sources/language";
import type { SourceReleaseReader } from "@bernouy/ulvia-sources";
import { sourceExecutionProjection } from "@bernouy/ulvia-sources/execution";
import type { ProviderInstanceRecord } from "@bernouy/ulvia-provider";
import type {
    ProviderExecutionSupport,
    ExecutionPlan,
    SourceExecutionRelease,
} from "../system/execution/validation/support";

export function providerReport(
    instance: ProviderInstanceRecord,
    plan: ExecutionPlan,
    buildVersion: string,
): ProviderRuntimeReport {
    return {
        protocol: "ulvia-provider/v1",
        providerId: plan.manifest.providerId,
        instanceId: instance.id,
        account: { id: instance.id, label: instance.label },
        buildVersion,
        manifest: { version: plan.manifest.version, digest: plan.manifest.digest as ProviderManifestDigest },
        implementations: plan.contracts.map((contract) => ({
            ...contract,
            digest: contract.digest as ReleaseDigest,
            status: "ready" as const,
        })),
    };
}

/** Report only an exact Source backed by the instance plan and this image's mounted API. */
export async function sourceReport(
    instance: ProviderInstanceRecord,
    plan: ExecutionPlan,
    support: ProviderExecutionSupport,
    catalogue: SourceReleaseReader,
    pin?: SourceExecutionRelease,
): Promise<ProviderRuntimeReport> {
    const report = providerReport(instance, plan, support.buildVersion);
    if (!pin) {
        return report;
    }
    if (
        !plan.sources?.some(
            (selected) =>
                selected.sourceId === pin.sourceId &&
                selected.version === pin.version &&
                selected.digest === pin.digest,
        )
    ) {
        throw new TypeError("Source is not installed in this instance");
    }
    support.assertSource(pin, `report:${instance.id}`);
    const source = await catalogue.get(pin.sourceId, pin.version);
    if (!source || source.digest !== pin.digest) {
        throw new TypeError("Installed Source is unavailable");
    }
    const { api, provider } = await sourceExecutionProjection(source);
    const implementation = report.implementations.find(
        (item) =>
            item.contractId === api.release.contractId &&
            item.version === api.release.version &&
            item.digest === api.digest,
    );
    if (!provider || !implementation) {
        throw new TypeError("Source API is not mounted");
    }
    return {
        ...report,
        providerId: provider.providerId,
        manifest: {
            version: provider.version,
            digest: `sha256:${createHash("sha256").update(canonicalizeIJson(provider)).digest("hex")}` as ProviderManifestDigest,
        },
        implementations: [implementation],
    };
}
