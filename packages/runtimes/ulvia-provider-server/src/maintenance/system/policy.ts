import { readRetainedContracts } from "@bernouy/ulvia-provider/build";
import { priorSourceKinds } from "./predecessor/sourceKinds";
import { priorSearchFields } from "./predecessor/searchFields";
import { compareContractReleases } from "@bernouy/ulvia-sources/language/compatibility";
import { canonicalizeIJson } from "@bernouy/ulvia-sources/language/protocol";
import { resolveContract } from "@bernouy/ulvia-sources/language";
import type { AdmittedContractRelease } from "@bernouy/ulvia-sources/language";
import { formsMigrationContracts } from "@bernouy/forms/migration/mongo";
import { ProviderExecutionSupport } from "../../runtime/instances/system/execution/validation/support";
import type { ExecutionPlan, ExecutionRelease } from "../../runtime/instances/system/execution/validation/support";
import type { LoadedSystemArtifacts } from "../../runtime/instances/system/artifacts";
import type { migrationStores } from "../forms/stores";
import reviewed from "./reviewed.json";

const key = (pin: ExecutionRelease) => `${pin.contractId}@${pin.version}:${pin.digest}`;

/** Historical metadata is readable only for these explicit recipes, never mounted as executable code. */
export async function migrationMetadataSupport(current: ProviderExecutionSupport) {
    const forms = await formsMigrationContracts();
    const pins = [
        ...current.releases,
        ...(await readRetainedContracts()).map(({ release, digest }) => ({
            contractId: release.contractId,
            version: release.version,
            digest,
        })),
        ...reviewed.flatMap((source) => source.contracts),
        ...forms.map(({ release, digest }) => ({ contractId: release.contractId, version: release.version, digest })),
    ];
    return new ProviderExecutionSupport({
        providerId: current.providerId,
        buildVersion: current.buildVersion,
        releases: [...new Map(pins.map((pin) => [key(pin), pin])).values()],
    });
}

export function requiresSystemMigration(source: ExecutionPlan, current: ProviderExecutionSupport) {
    const supported = new Set(current.releases.map(key));
    if (source.contracts.every((pin) => supported.has(key(pin)))) {
        return source.format !== "ulvia-source/v1";
    }
    if (source.contracts.some((pin) => pin.contractId === "ulvia/cms.forms" && pin.version.startsWith("1."))) {
        return false;
    }
    const snapshot = reviewed.find(
        (row) =>
            row.manifest.providerId === source.manifest.providerId &&
            row.manifest.version === source.manifest.version &&
            row.manifest.digest === source.manifest.digest,
    );
    const known = new Set(snapshot?.contracts.map(key));
    if (!snapshot || source.contracts.some((pin) => !known.has(key(pin)))) {
        throw new Error("SYSTEM_MIGRATION_SOURCE_UNSUPPORTED");
    }
    return true;
}

/** Preserve every surviving HTTP exposure and domain contract; only declared retirements may disappear. */
export async function assertSystemMigrationSemantics(
    source: ExecutionPlan,
    stores: ReturnType<typeof migrationStores>,
    artifacts: LoadedSystemArtifacts,
    retirements: readonly AdmittedContractRelease[],
) {
    for (const pin of source.contracts) {
        const stored = await stores.releases.get(pin.contractId, pin.version);
        const target = artifacts.contracts.find(({ release }) => release.contractId === pin.contractId);
        if (!stored || !target) {
            throw new Error("SYSTEM_MIGRATION_RELEASE_MISSING");
        }
        const previous = await resolveContract(stores.releases, stored.admission);
        const retirement = retirements.find(({ release }) => release.contractId === pin.contractId)?.release;
        const after = target.capabilities.map(({ definition }) => definition);
        const kept = [];
        for (const { definition: capability } of previous.capabilities) {
            const replacement = after.find(({ id }) => id === capability.id);
            const declaration = retirement?.capabilities.find(({ id }) => id === capability.id);
            if (!replacement) {
                if (!declaration?.deprecation?.retirement) {
                    throw new Error(`SYSTEM_MIGRATION_CAPABILITY_NOT_RETIRED:${pin.contractId}:${capability.id}`);
                }
                continue;
            }
            for (const binding of capability.bindings) {
                const next = replacement.bindings.find(({ id }) => id === binding.id);
                if (binding.transport === "http" && canonicalizeIJson(binding) !== canonicalizeIJson(next ?? null)) {
                    throw new Error(`SYSTEM_MIGRATION_HTTP_CHANGED:${pin.contractId}:${capability.id}`);
                }
                if (!next && !declaration?.bindings.find(({ id }) => id === binding.id)?.deprecation?.retirement) {
                    throw new Error("SYSTEM_MIGRATION_BINDING_NOT_RETIRED");
                }
            }
            kept.push({ ...capability, bindings: capability.bindings.filter(({ transport }) => transport === "http") });
        }
        const { extends: _beforeParent, ...before } = previous.release;
        const { extends: _afterParent, ...next } = target.release;
        const comparison = compareContractReleases(
            { ...before, capabilities: kept },
            {
                ...next,
                capabilities: ["ulvia/repository", "ulvia/cms.installations", "ulvia/cms.authoring"].includes(
                    pin.contractId,
                )
                    ? priorSearchFields(priorSourceKinds(after))
                    : after,
            },
        );
        if (!comparison.consumerCompatible) {
            const paths = comparison.issues
                .filter(({ requiredBump }) => requiredBump === "major")
                .slice(0, 8)
                .map(({ path, code }) => path ?? code)
                .join(",");
            throw new Error(`SYSTEM_MIGRATION_DOMAIN_CHANGED:${pin.contractId}:${paths}`);
        }
    }
}
