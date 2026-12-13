import type { ProviderInstanceRecord, SystemUpgradeInput, SystemUpgradeReview } from "@bernouy/ulvia-provider";
import { assertSystemUpgrade } from "@bernouy/ulvia-provider";
import type { ProviderExecutionSupport } from "../validation/support";
import type { SystemBootstrap } from "../SystemBootstrap";
import type { createNativeSourceGateway } from "../../../../gateway/native/sources";
import { compareSourceReleases } from "@bernouy/ulvia-sources";
import { canonicalizeIJson } from "@bernouy/ulvia-sources/language/protocol";
import { createHash } from "node:crypto";
import { assertSystemSources, installedSourcePlan } from "./installed";

type Gateway = Awaited<ReturnType<typeof createNativeSourceGateway>>;
export async function nativeRegistryPlan(
    instance: ProviderInstanceRecord,
    gateway: Gateway,
    support: ProviderExecutionSupport,
    endpoint: string,
    system: SystemBootstrap,
) {
    const source = await installedSourcePlan(instance, gateway, support, endpoint);
    const inventory = await system.available();
    const id = "ulvia/repository";
    const pin = inventory.sources?.find((item) => item.sourceId === id);
    const api = inventory.contracts.find((item) => item.contractId === id);
    if (!pin || !api || canonicalizeIJson(inventory.manifest) !== canonicalizeIJson(source.manifest)) {
        throw new Error("Complete the reviewed system upgrade before enabling this Registry");
    }
    const target = {
        ...source,
        sources: [...source.sources.filter((item) => item.sourceId !== id), pin],
        contracts: [...source.contracts.filter((item) => item.contractId !== id), api],
    };
    await assertSystemSources(target, gateway.sources, support);
    return { source, target };
}

export async function nativeUpgradeReview(
    instance: ProviderInstanceRecord,
    input: SystemUpgradeInput,
    gateway: Gateway,
    support: ProviderExecutionSupport,
    system: SystemBootstrap,
    endpoint: string,
): Promise<SystemUpgradeReview> {
    if (instance.status !== "ready" || instance.revision !== input.expectedRevision) {
        throw Object.assign(new Error("System upgrade requires the current instance revision"), { status: 409 });
    }
    const source = await installedSourcePlan(instance, gateway, support, endpoint);
    const head = await gateway.selections.current(gateway.scope);
    const target = await system.upgrade(source);
    if (input.manifestDigest !== target.manifest.digest || !target.sources) {
        throw new Error("Requested system release is unavailable");
    }
    assertSystemUpgrade(source, target);
    const shipped = await system.sourceInventory();
    for (const pin of target.sources) {
        support.assertSource(pin, "system upgrade");
        const before = source.sources.find((item) => item.sourceId === pin.sourceId);
        if (!before || before.digest === pin.digest) {
            continue;
        }
        const previous = await gateway.sources.get(pin.sourceId, before.version);
        const next = shipped.find((item) => item.digest === pin.digest);
        if (!previous || previous.digest !== before.digest || !next) {
            throw new Error("Exact system Source unavailable");
        }
        const comparison = compareSourceReleases(previous, next);
        if (!comparison.api.validEvolution || !comparison.api.consumerCompatible) {
            throw new Error("Incompatible Source release");
        }
    }
    if (!head || canonicalizeIJson(head) !== canonicalizeIJson(await gateway.selections.current(gateway.scope))) {
        throw new Error("Missing current Source selection");
    }
    const planDigest =
        "sha256:" +
        createHash("sha256")
            .update(
                canonicalizeIJson({
                    instanceId: instance.id,
                    administratorSub: input.administratorSub,
                    expectedRevision: instance.revision,
                    source,
                    target,
                    head,
                }),
            )
            .digest("hex");
    return { expectedRevision: instance.revision, source, target, planDigest };
}
