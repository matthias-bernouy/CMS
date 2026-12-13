import { SourceReturnConnections } from "@bernouy/cms-gateway/source/connections";
import { createSourceGatewayClient } from "@bernouy/cms-gateway/source/node";
import type { SourceReturnConnectionOwner } from "@bernouy/cms-gateway/source/connections";
import type { AdmittedSourceRelease, SourceReleaseReader } from "@bernouy/ulvia-sources";

/** Explicit test memory storage; production hosts must supply their encrypted scoped CAS adapter. */
export async function nativeReturnClient(
    owner: SourceReturnConnectionOwner,
    installationId: string,
    gatewayOrigin: string,
    token: string,
    source: AdmittedSourceRelease,
    sources: SourceReleaseReader,
    now: () => number,
) {
    const records = new Map<string, string>();
    const connections = new SourceReturnConnections({
        owner,
        storage: {
            get: async (key) => records.get(key) ?? null,
            compareAndSet: async (key, expected, value) => {
                if ((records.get(key) ?? null) !== expected) {
                    return false;
                }
                records.set(key, value);
                return true;
            },
        },
    });
    await connections.configure({ installationId, gatewayOrigin, token, generation: 1 });
    return createSourceGatewayClient({ source, sources, connections, installationId, now });
}
