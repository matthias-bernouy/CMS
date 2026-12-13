import { EventDefinitions } from "@bernouy/cms-events";
import type { EventServices } from "@bernouy/cms-events";
import { canonicalizeIJson } from "@bernouy/ulvia-sources/language/protocol";
import type { createNativeSourceGateway } from "../../../gateway/native/sources";
import { SourceGatewayError } from "@bernouy/cms-gateway/source";
import type { SourceSelectionReader } from "@bernouy/ulvia-sources/runtime";

/** Full native head identity fences the bounded incremental declaration sweep. No observations or grants are cached. */
export function nativeEventInventory(
    gateway: Pick<Awaited<ReturnType<typeof createNativeSourceGateway>>, "scope" | "routes"> & {
        readonly selections: SourceSelectionReader;
    },
    services: () => EventServices,
) {
    let completed: string | undefined;
    let reading: string | undefined;
    let cursor: string | undefined;
    let unavailable = false;
    return async (limit: number) => {
        if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) {
            throw new RangeError("Event inventory batch must contain 1..100 entries");
        }
        const head = await gateway.selections.current(gateway.scope);
        if (!head) {
            throw new Error("Native Event selections are unavailable");
        }
        const key = canonicalizeIJson(head);
        if (key === completed) {
            return;
        }
        if (key !== reading) {
            cursor = undefined;
            unavailable = false;
            reading = key;
        }
        const selected = await gateway.selections.get(gateway.scope);
        if (!selected || selected.revision !== head.revision) {
            throw new Error("Native Event selections changed during inventory");
        }
        let count = 0;
        for (const pin of [...selected.selections].sort((a, b) =>
            a.sourceId < b.sourceId ? -1 : a.sourceId > b.sourceId ? 1 : 0,
        )) {
            const api = await gateway.routes.describe(gateway.scope, pin.sourceId);
            if (!api || canonicalizeIJson(api.selectionState) !== key) {
                throw new Error("Native Event selection head changed during metadata lookup");
            }
            const events = [...api.events].sort((a, b) => {
                const left = `${a.owner.sourceId}\0${a.definition.id}`;
                const right = `${b.owner.sourceId}\0${b.definition.id}`;
                return left < right ? -1 : left > right ? 1 : 0;
            });
            for (const event of events) {
                const id = `${pin.sourceId}\0${event.owner.sourceId}\0${event.definition.id}`;
                if (cursor !== undefined && id <= cursor) {
                    continue;
                }
                try {
                    await new EventDefinitions(services()).resolve(
                        {
                            siteId: gateway.scope.siteId,
                            installationId: pin.installationId,
                            namespace: event.owner.sourceId,
                        },
                        event.definition.id,
                    );
                } catch (error) {
                    if (
                        !(error instanceof SourceGatewayError) ||
                        !["installation_unavailable", "not_ready"].includes(error.code)
                    ) {
                        throw error;
                    }
                    unavailable = true;
                }
                cursor = id;
                if (++count === limit) {
                    return;
                }
            }
        }
        if (canonicalizeIJson(await gateway.selections.current(gateway.scope)) !== key) {
            throw new Error("Native Event selections changed after inventory");
        }
        if (!unavailable) {
            completed = key;
        }
        cursor = undefined;
        unavailable = false;
    };
}
