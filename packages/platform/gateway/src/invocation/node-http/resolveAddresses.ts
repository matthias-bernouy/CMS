import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import type { ResolvedAddress } from "./addressPolicy";

export async function resolveHttpAddresses(hostname: string): Promise<readonly ResolvedAddress[]> {
    const family = isIP(hostname);
    if (family === 4 || family === 6) {
        return [{ address: hostname, family }];
    }
    return (await lookup(hostname, { all: true, verbatim: true })).filter(
        (address): address is ResolvedAddress => address.family === 4 || address.family === 6,
    );
}
