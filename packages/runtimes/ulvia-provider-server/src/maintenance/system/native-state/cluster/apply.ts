import type { OfficialSourceClusterOptions } from "./interfaces";
import { captureClusterContext } from "./context";
import { officialSourceClusterPlan } from "./plan";
import { scanOfficialSourceCluster } from "./scan";
import { applyOfficialSourceState } from "../execution/application";

export async function applyOfficialSourceCluster(input: OfficialSourceClusterOptions, expectedDigest: string) {
    if (!/^sha256:[a-f0-9]{64}$/u.test(expectedDigest)) {
        throw new Error("SYSTEM_SOURCE_STATE_CLUSTER_PLAN_INVALID");
    }
    const options = captureClusterContext(input);
    const before = await officialSourceClusterPlan(options);
    if (before.digest !== expectedDigest) {
        throw new Error("SYSTEM_SOURCE_STATE_CLUSTER_PLAN_CHANGED");
    }
    for await (const row of scanOfficialSourceCluster(options)) {
        await options.assertMaintenance();
        await applyOfficialSourceState({ ...options, ...row });
        await options.completedInstance?.(row.instance.id);
    }
    if ((await officialSourceClusterPlan(options)).digest !== expectedDigest) {
        throw new Error("SYSTEM_SOURCE_STATE_CLUSTER_PLAN_CHANGED");
    }
    return before;
}
