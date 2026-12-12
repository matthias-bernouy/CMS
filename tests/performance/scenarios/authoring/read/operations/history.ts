import { randomUUID } from "node:crypto";
import { authoringFixture } from "../../fixture";
import { assertCondition, requireRecord } from "../../../queries/types";
import type { ContractParentReference } from "@bernouy/ulvia-sources/language";
import type { ScenarioClient } from "../../../../harness/clients/session";
import type { PreparedSample } from "../../../../harness/execution/samples";
import type { Variant } from "../../../../capabilities/types";

/** Seed real durable history, verify pagination and never count preparation as a measured read. */
export async function preparePublicationHistory(
    client: ScenarioClient,
    binding: string,
    implementation: ContractParentReference,
    variant: Variant,
    foreign: ScenarioClient,
    invalid: (input: Readonly<Record<string, unknown>>) => Promise<void>,
): Promise<PreparedSample> {
    const state = await authoringFixture(client, "get-publication-operation", implementation);
    const owned = new Set([String(state.input.operationId)]);
    let latestOwned = String(state.input.operationId);
    const close = async () => {
        await state.fixture("discard-preparation", { preparationId: state.prepared!.preparationId });
    };
    const count = variant === "large" ? 33 : variant === "history" ? 17 : variant === "invalidation" ? 2 : 1;
    const input = { limit: 32 };
    const oracle = (value: unknown) => {
        const page = requireRecord(value);
        assertCondition(
            Array.isArray(page.items) && page.items.length <= input.limit,
            "publication-history-page-bound",
        );
        let previous: string | undefined;
        for (const value of page.items) {
            const item = requireRecord(value);
            assertCondition(
                typeof item.operationId === "string" && (!previous || item.operationId < previous),
                "publication-history-order",
            );
            previous = item.operationId;
            assertCondition(
                Object.keys(item).every((key) =>
                    [
                        "operationId",
                        "preparationId",
                        "expectedDigest",
                        "status",
                        "createdAt",
                        "updatedAt",
                        "errorCode",
                    ].includes(key),
                ),
                "publication-history-projection",
            );
            if (owned.has(item.operationId)) {
                assertCondition(
                    item.preparationId === state.prepared!.preparationId &&
                        item.expectedDigest === state.prepared!.digest &&
                        item.status === "succeeded",
                    "publication-history-owned-reference",
                );
            }
        }
        assertCondition(page.nextCursor === undefined || page.nextCursor === previous, "publication-history-cursor");
    };
    try {
        if (variant === "invalidation") {
            const prime = await state.call("list-publication-operations", binding, input, oracle);
            assertCondition(prime.observation.validated, "publication-history-prime-failed");
        }
        for (let index = 1; index < count; index += 1) {
            const added = await state.call("publish-collection-operation", "http", state.publication, undefined, {
                idempotencyKey: randomUUID(),
                complete: (id, signal, recordPoll) => {
                    owned.add(id);
                    latestOwned = id;
                    return state.complete(id, signal, recordPoll);
                },
            });
            assertCondition(added.observation.validated, "publication-history-seed-failed");
        }
    } catch (error) {
        await close();
        throw error;
    }
    return {
        send: async () =>
            (
                await state.call("list-publication-operations", binding, input, (value) => {
                    oracle(value);
                    const page = requireRecord(value);
                    assertCondition(
                        Array.isArray(page.items) &&
                            page.items.some((item) => requireRecord(item).operationId === latestOwned),
                        "publication-history-owned-operation-missing",
                    );
                })
            ).observation,
        async verify() {
            const found = new Set<string>();
            let cursor: string | undefined;
            const cursors = new Set<string>();
            do {
                assertCondition(!cursors.has(cursor ?? "start"), "publication-history-repeated-cursor");
                cursors.add(cursor ?? "start");
                const page = requireRecord(
                    await state.fixture("list-publication-operations", { ...input, ...(cursor ? { cursor } : {}) }),
                );
                oracle(page);
                for (const value of page.items as unknown[]) {
                    const item = requireRecord(value);
                    if (owned.has(String(item.operationId))) {
                        found.add(String(item.operationId));
                    }
                }
                cursor = page.nextCursor as string | undefined;
            } while (cursor && found.size < owned.size);
            assertCondition(found.size === owned.size, "publication-history-pagination-omitted-owned-operation");
            const denied = await foreign("ulvia/cms.authoring", "list-publication-operations", "http", input);
            assertCondition(
                !denied.observation.validated && [401, 403].includes(denied.observation.status),
                "publication-history-foreign-session",
            );
            await invalid(input);
            const stillPresent = await state.call("get-publication-operation", "http", state.input, (value) => {
                const detail = requireRecord(value);
                assertCondition(
                    detail.status === "succeeded" && requireRecord(detail.result).digest === state.prepared!.digest,
                    "publication-history-refusal-mutated-operation",
                );
            });
            assertCondition(stillPresent.observation.validated, "publication-history-detail-lost");
        },
        close,
    };
}
