import { AccountEventWorker } from "@bernouy/auth";
import { sourceTargetPin } from "@bernouy/cms-gateway/source";
import type { ProviderStores } from "../../stores/providerStores";
import type { createNativeSourceGateway } from "../../gateway/native/sources";
import type { SourceMachineCallerOptions } from "../../gateway/native/sources/caller/interfaces";
import { createSourceMachineCaller } from "../../gateway/native/sources/caller/machine";

/** Access owns account facts; publication uses its current code-bound Source dependency, never direct Events services. */
export function composeNativeAccountEvents(
    stores: ProviderStores,
    gateway: Awaited<ReturnType<typeof createNativeSourceGateway>>,
    options: SourceMachineCallerOptions,
) {
    const caller = createSourceMachineCaller(options);
    return new AccountEventWorker(
        stores.accountEvents,
        {
            async publish(intent) {
                const target = await gateway.routes.resolve(gateway.scope, "ulvia/cms.events");
                if (!target) {
                    throw new Error("Events Source is unavailable");
                }
                const result = await caller.invoke(
                    "ulvia/cms.events",
                    "events.publish",
                    {
                        contractId: "ulvia/cms.access",
                        eventType: intent.type,
                        occurrenceId: intent.occurrenceId,
                        payloadJson: intent.payloadJson,
                    },
                    { authority: "source", expectedTarget: sourceTargetPin(target) },
                    intent.causation,
                );
                if (result.kind !== "success") {
                    throw new Error("Account Event publication was refused");
                }
            },
        },
        (eventType, occurrenceId, code) =>
            stores.logger.warn("access.event.publication.failed", { eventType, occurrenceId, code }),
    );
}
