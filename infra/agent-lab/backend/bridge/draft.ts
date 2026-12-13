import type { UlviaClient } from "@bernouy/ulvia-client";
import { authorizeCall, contentContract, verifyUpdate } from "../policy";
import type { DraftScope, Run, Page } from "../types";
export function draftBridge(
    client: Pick<UlviaClient, "help" | "call">,
    scope: DraftScope,
    run: Run,
    update: (mutate: () => void) => Promise<void>,
    event: (type: string, value: unknown) => Promise<void>,
    signal: AbortSignal,
    abort: () => void,
) {
    let observed: Page | undefined;
    return async (method: string, args: unknown[]) => {
        signal.throwIfAborted();
        if (run.pendingMutation) {
            throw new Error("A draft command needs reconciliation before further calls");
        }
        if (method === "search") {
            return {
                items: ["pages.get", ...(scope.fields.length ? ["pages.update"] : [])].map((id) => ({
                    contractId: contentContract,
                    id,
                })),
                taskScope: scope,
            };
        }
        if (method === "help") {
            if (args[0] !== contentContract || !["pages.get", "pages.update"].includes(String(args[1]))) {
                throw new Error("Capability outside task scope");
            }
            return client.help(contentContract, String(args[1]));
        }
        if (
            method !== "call" ||
            typeof args[0] !== "string" ||
            typeof args[1] !== "string" ||
            !args[2] ||
            typeof args[2] !== "object" ||
            Array.isArray(args[2])
        ) {
            throw new Error("Invalid capability bridge request");
        }
        const input = args[2] as Record<string, unknown>;
        authorizeCall(scope, args[0], args[1], input, observed);
        const mutation = args[1] === "pages.update";
        const before = observed;
        await event("capability.request", { contractId: args[0], capabilityId: args[1], input });
        if (mutation) {
            await update(() => {
                run.pendingMutation = true;
            });
        }
        let result: Page;
        try {
            signal.throwIfAborted();
            result = await client.call<Page>(args[0], args[1], input, { signal: signal });
        } catch (error) {
            if (run.pendingMutation) {
                abort();
            }
            throw error;
        }
        if (mutation && before) {
            result = await client.call<Page>(contentContract, "pages.get", { id: scope.pageId });
            verifyUpdate(before, result, input);
            await update(() => {
                run.pendingMutation = false;
                run.verifiedPage = result;
            });
            await event("verification", {
                revision: result.revision,
                description: result.description,
                visible: result.visible,
            });
        }
        observed = result;
        await event("capability.result", { id: result.id, revision: result.revision, visible: result.visible });
        return result;
    };
}
