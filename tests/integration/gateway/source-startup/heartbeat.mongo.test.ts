import { expect, spyOn, test } from "bun:test";
import { SourceApiCatalogue } from "@bernouy/repository/sources/execution";
import { initializationExecution } from "../../../../packages/runtimes/ulvia-provider-server/src/runtime/stores/collections/initializationExecution";
import { contentMongo } from "../../content/mongo";
import { ordinarySourceHostFixture } from "../source-host/fixture";

const integration = process.env.ULVIA_RUN_SOURCES_MIGRATION_MONGO === "1" ? test : test.skip;

integration(
    "initialization accepts one identical heartbeat during review and fences all pins again",
    async () => {
        const mongo = await contentMongo();
        try {
            const f = await ordinarySourceHostFixture(mongo.url, undefined, "fresh");
            try {
                const lease = await f.nativeHost().sourceGateway(f.instance);
                const gateway = lease.resource;
                const store = gateway.installations;
                const original = store.authorityState.bind(store);
                const read = initializationExecution(gateway, new SourceApiCatalogue(gateway.sources));
                let mode: "stable" | "heartbeat" | "racing" | "changed" = "stable";
                let batches = 0;
                // The resolver already holds its own bound reader. Interleave a real write
                // only at the final, cross-installation authority check.
                const probe = spyOn(store, "authorityState").mockImplementation(async (refs) => {
                    if (refs.length > 1) {
                        batches++;
                        if (mode === "racing" || (mode !== "stable" && batches === 1)) {
                            const ref = refs[batches - 1]!;
                            const row = (await store.get(ref))!;
                            const report = row.observation!.report;
                            await store.recordObservation(
                                ref,
                                row.revision,
                                mode === "changed"
                                    ? { ...report, account: { ...report.account, label: "Changed" } }
                                    : report,
                            );
                        }
                    }
                    return original(refs);
                });
                try {
                    const baseline = await read();
                    expect(batches).toBe(1);
                    mode = "heartbeat";
                    batches = 0;
                    expect((await read()).fingerprint).toBe(baseline.fingerprint);
                    expect(batches).toBe(2);
                    mode = "racing";
                    batches = 0;
                    await expect(read()).rejects.toMatchObject({ status: 409 });
                    expect(batches).toBe(2);
                    mode = "changed";
                    batches = 0;
                    await expect(read()).rejects.toMatchObject({ status: 409 });
                } finally {
                    probe.mockRestore();
                    lease.release();
                }
            } finally {
                await f.close();
            }
        } finally {
            await mongo.close();
        }
    },
    180_000,
);
