import { beforeAll, expect, test } from "bun:test";
import { inventoryFixture } from "../../../../fixtures/inventory";
import { preparePublicationHistory } from "../operations/history";
import { sourceModel } from "./model";
import type { ContractParentReference } from "@bernouy/ulvia-sources/language";
import type { ScenarioClient } from "../../../../harness/clients/session";
let implementation: ContractParentReference;
beforeAll(async () => {
    implementation = (await inventoryFixture()).target.release;
});

const denied: ScenarioClient = async () => ({
    output: undefined,
    observation: {
        traceId: "foreign",
        durationMs: 1,
        requestBytes: 1,
        responseBytes: 1,
        status: 403,
        validated: false,
        completed: true,
        streamConsumed: true,
    },
});

test.each(["large", "history"] as const)(
    "publication %s prepares real distinct jobs and traverses pagination outside the measured read",
    async (variant) => {
        const model = sourceModel();
        model.finishBeforePrime();
        let invalidChecks = 0;
        const sample = await preparePublicationHistory(
            model.client,
            "http",
            implementation,
            variant,
            denied,
            async () => {
                invalidChecks += 1;
            },
        );
        expect(model.events.filter((event) => event === "read:publish-collection-operation:http")).toHaveLength(
            variant === "large" ? 33 : 17,
        );
        expect((await sample.send()).validated).toBe(true);
        await sample.verify?.();
        expect(invalidChecks).toBe(1);
        await sample.close?.();
        expect(model.prepared.size).toBe(0);
    },
);

test("publication history invalidation rejects a stale primed list even when the previous operation remains present", async () => {
    const model = sourceModel();
    const sample = await preparePublicationHistory(
        model.client,
        "http",
        implementation,
        "invalidation",
        denied,
        async () => {},
    );
    expect(model.events.filter((event) => event === "read:publish-collection-operation:http")).toHaveLength(2);
    model.stale();
    expect((await sample.send()).validated).toBe(false);
    await sample.close?.();
});
