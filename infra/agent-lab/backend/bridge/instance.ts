import type { UlviaClient, CallOptions, CatalogueInput } from "@bernouy/ulvia-client";

type Client = Pick<UlviaClient, "search" | "discover" | "contracts" | "describe" | "help" | "invoke">;
type Hooks = {
    authorize(): Promise<void>;
    event(type: string, value: unknown): Promise<void>;
    pending(value: boolean): Promise<void>;
    abort(): void;
};
function object(value: unknown): Record<string, unknown> {
    if (!value || typeof value !== "object" || Array.isArray(value)) {
        throw new Error("SDK input must be a JSON object");
    }
    return value as Record<string, unknown>;
}
function identity(value: unknown): string {
    if (typeof value !== "string" || !value || value.length > 193) {
        throw new Error("Invalid capability identity");
    }
    return value;
}
function catalogue(value: unknown = {}): CatalogueInput {
    const input = object(value);
    if (
        input.limit !== undefined &&
        (!Number.isInteger(input.limit) || Number(input.limit) < 1 || Number(input.limit) > 20)
    ) {
        throw new Error("Discovery pages must contain 1..20 entries");
    }
    return input as CatalogueInput;
}
export function instanceBridge(client: Client, hooks: Hooks, signal: AbortSignal) {
    let uncertain = false;
    const call = async (contract: unknown, capability: unknown, value: unknown = {}, options: unknown = {}) => {
        const contractId = identity(contract);
        const capabilityId = identity(capability);
        const input = object(value);
        const supplied = object(options);
        if (
            Object.keys(supplied).some((key) => key !== "idempotencyKey") ||
            (supplied.idempotencyKey !== undefined && typeof supplied.idempotencyKey !== "string")
        ) {
            throw new Error("Only an idempotencyKey may be supplied as call options");
        }
        const description = await client.describe(contractId, capabilityId, { signal });
        const effect = description.behavior?.effect;
        if (effect !== "query" && effect !== "command") {
            throw new Error("Authoritative capability behavior is required");
        }
        await hooks.authorize();
        signal.throwIfAborted();
        await hooks.event("capability.request", { contractId, capabilityId, effect, input });
        if (effect === "command") {
            await hooks.pending(true);
        }
        let result: unknown;
        try {
            signal.throwIfAborted();
            if (uncertain) {
                throw new Error("An earlier command needs reconciliation before further calls");
            }
            result = await client.invoke(description, input, { ...supplied, signal } as CallOptions);
        } catch (error) {
            if (effect === "command") {
                // HTTP status alone does not establish that a submitted command had no effect.
                uncertain = true;
                hooks.abort();
            }
            throw error;
        }
        if (effect === "command") {
            await hooks.pending(false);
        }
        await hooks.event("capability.result", {
            contractId,
            capabilityId,
            effect,
            execution: description.behavior.execution,
            result,
        });
        return result;
    };
    return async (method: string, args: unknown[]) => {
        signal.throwIfAborted();
        if (uncertain) {
            throw new Error("An earlier command needs reconciliation before further calls");
        }
        if (!Array.isArray(args) || args.length > 4 || JSON.stringify(args).length > 128 * 1024) {
            throw new Error("Invalid SDK bridge input");
        }
        switch (method) {
            case "search":
                if (args[0] !== undefined && typeof args[0] !== "string") {
                    throw new Error("Search query must be a string");
                }
                return client.search(args[0] as string | undefined, catalogue(args[1]));
            case "discover":
                return client.discover(catalogue(args[0]), { signal });
            case "contracts":
                return client.contracts(catalogue(args[0]));
            case "describe":
                return client.describe(identity(args[0]), identity(args[1]), { signal });
            case "help":
                return client.help(identity(args[0]), identity(args[1]));
            case "searchDocumentation":
                return call("ulvia/cms.installations", "documentation.search", args[0]);
            case "readDocumentation":
                return call("ulvia/cms.installations", "documentation.get", args[0]);
            case "call":
                return call(args[0], args[1], args[2], args[3]);
            default:
                throw new Error("Unknown SDK method");
        }
    };
}
