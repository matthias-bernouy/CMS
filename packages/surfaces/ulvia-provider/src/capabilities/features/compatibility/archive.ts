import reviewV1 from "./archived/execution/review-v1.json";
import operator10 from "./archived/execution/operator-v1.0.json";
import browserFinal from "./archived/execution/browser-final.json";
import agents21 from "./archived/execution/agents-v2.1.json";
import agents20 from "./archived/execution/agents-v2.0.json";
import browser11 from "./archived/execution/browser-media.json";
import agentPlatform from "./archived/execution/agent-platform.json";
import historical from "./retained.json";
import cutover from "./archived/pre-http-cutover.json";
import { verifyStoredContractReleaseJson } from "@bernouy/ulvia-contracts";

/** Build/review data only. Reading an immutable snapshot never grants implementation support. */
export async function readHistoricalContracts() {
    const rows = new Map(
        [
            ...historical,
            ...reviewV1,
            ...operator10,
            ...agents20,
            ...agents21,
            ...browser11,
            ...browserFinal,
            ...agentPlatform,
            ...cutover,
        ].map((row) => [row.digest, row]),
    );
    return Promise.all(
        [...rows.values()].map(({ canonicalJson, digest }) => verifyStoredContractReleaseJson(canonicalJson, digest)),
    );
}
