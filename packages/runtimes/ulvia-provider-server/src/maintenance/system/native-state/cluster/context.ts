import type { OfficialSourceClusterOptions } from "./interfaces";
import { canonicalizeIJson, parseStrictJson, deepFreeze } from "@bernouy/ulvia-sources/language/protocol";

export function captureClusterContext(options: OfficialSourceClusterOptions): OfficialSourceClusterOptions {
    const { mongo, endpoint, clock, assertMaintenance, completedInstance } = options;
    const store = options.credentials;
    return Object.freeze({
        mongo,
        endpoint,
        clock,
        assertMaintenance,
        completedInstance,
        artifacts: Object.freeze({
            ...options.artifacts,
            plan: deepFreeze(
                parseStrictJson(canonicalizeIJson(options.artifacts.plan), 512 * 1024, 16),
            ) as OfficialSourceClusterOptions["artifacts"]["plan"],
            sources: Object.freeze([...options.artifacts.sources]),
        }),
        credentials: Object.freeze({
            create: store.create.bind(store),
            read: store.read.bind(store),
            state: store.state.bind(store),
            findByKeyId: store.findByKeyId.bind(store),
            activeStateByKeyId: store.activeStateByKeyId.bind(store),
            revoke: store.revoke.bind(store),
        }),
    });
}
