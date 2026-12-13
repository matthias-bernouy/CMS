import { SourceReturnConnections } from "@bernouy/cms-gateway/source/connections";
import type {
    SourceReturnConnectionOwner,
    SourceReturnConnectionConfiguration,
} from "@bernouy/cms-gateway/source/connections";

export const owner: SourceReturnConnectionOwner = {
    instanceId: "cms-a",
    siteId: "site-a",
    runtimeInstanceId: "runtime-a",
    accountId: "account-a",
    source: { sourceId: "example/content", version: "1.0.0", digest: `sha256:${"a".repeat(64)}` },
};
export const configuration = (generation = 1): SourceReturnConnectionConfiguration => ({
    installationId: "same-opaque-id",
    generation,
    gatewayOrigin: "https://cms.example.test",
    token: `private-reverse-token-${"x".repeat(48)}`,
});
export function connectionFixture() {
    const records = new Map<string, string>();
    const calls = { read: 0, write: 0 };
    const storage = {
        get: async (key: string) => {
            calls.read++;
            return records.get(key) ?? null;
        },
        compareAndSet: async (key: string, expected: string | null, value: string) => {
            calls.write++;
            if ((records.get(key) ?? null) !== expected) {
                return false;
            }
            records.set(key, value);
            return true;
        },
    };
    const create = (scope = owner) => new SourceReturnConnections({ owner: scope, storage });
    return { records, calls, storage, create };
}
