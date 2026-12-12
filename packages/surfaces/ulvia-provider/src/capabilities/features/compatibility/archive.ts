import sourceEpoch from "./archived/source-epoch.json";
import historical from "./retained.json";
import cutover from "./archived/pre-http-cutover.json";
import { verifyStoredContractReleaseJson } from "@bernouy/ulvia-sources/language";

/** Build/review data only. Reading an immutable snapshot never grants implementation support. */
export async function readHistoricalContracts() {
    const rows = new Map([...historical, ...cutover, ...sourceEpoch].map((row) => [row.digest, row]));
    return Promise.all(
        [...rows.values()].map(({ canonicalJson, digest }) => verifyStoredContractReleaseJson(canonicalJson, digest)),
    );
}
