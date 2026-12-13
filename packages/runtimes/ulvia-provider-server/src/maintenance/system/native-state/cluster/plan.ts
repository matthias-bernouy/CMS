import { createHash } from "node:crypto";
import { canonicalizeIJson } from "@bernouy/ulvia-sources/language/protocol";
import type { OfficialSourceClusterOptions, OfficialSourceClusterPlan } from "./interfaces";
import { captureClusterContext } from "./context";
import { scanOfficialSourceCluster } from "./scan";
import { prepareOfficialSourceState } from "../execution/application/prepare";

/** Complete read-only preflight, including occupied/corrupt native state and scoped encrypted credentials. */
export async function officialSourceClusterPlan(
    input: OfficialSourceClusterOptions,
): Promise<OfficialSourceClusterPlan> {
    const options = captureClusterContext(input);
    const hash = createHash("sha256").update("ulvia-official-source-cluster-plan/v1\0");
    let instances = 0;
    let installations = 0;
    for await (const row of scanOfficialSourceCluster(options)) {
        const prepared = await prepareOfficialSourceState({ ...options, ...row });
        hash.update(
            canonicalizeIJson({
                instance: row.instance,
                proposal: row.proposal,
                accounts: prepared.accounts.digest,
                events: prepared.events.digest,
            }),
        );
        instances++;
        installations += row.proposal.installations.length;
    }
    return Object.freeze({
        format: "ulvia-official-source-cluster-plan/v1",
        digest: `sha256:${hash.digest("hex")}`,
        instances,
        installations,
    });
}
