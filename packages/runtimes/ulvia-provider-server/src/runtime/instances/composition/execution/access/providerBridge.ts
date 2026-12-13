import { CapabilityClientCatalogue, collectClientContracts } from "@bernouy/cms-gateway/client";
import type { ClientCatalogueRequest } from "@bernouy/cms-gateway/client";
import type { ExecutionGateway } from "./sources";
/** Generic Providers retain their own machine authority. There is no implicit user or Agent delegation. */
export function providerWorkspaceBridge(options: { gateway: ExecutionGateway; instanceId: string; owner: string }) {
    const { gateway } = options,
        tuple = JSON.parse(options.owner);
    if (
        !Array.isArray(tuple) ||
        tuple.length !== 3 ||
        tuple[0] !== options.instanceId ||
        tuple[1] !== gateway.siteId ||
        typeof tuple[2] !== "string"
    ) {
        throw new Error("Invalid workspace Provider scope");
    }
    let calls = 0,
        uncertain = false;
    const actor = async () => {
        if (uncertain) {
            throw new Error("An uncertain machine command requires inspection");
        }
        const route = await gateway.ownerRoute(gateway.siteId, tuple[2]);
        if (!route) {
            throw new Error("Current workspace Source authority is unavailable");
        }
        return gateway.machine(route);
    };
    const catalogue = new CapabilityClientCatalogue({
        contracts: async (_context, contractId) => {
            return collectClientContracts(contractId ? [contractId] : await gateway.selectedIds(), (id) =>
                gateway.invoker.resolveContract({ siteId: gateway.siteId, contractId: id }),
            );
        },
    });
    const object = (value: unknown) => {
        if (!value || typeof value !== "object" || Array.isArray(value)) {
            throw new Error("SDK object required");
        }
        return value as Record<string, unknown>;
    };
    const identity = (value: unknown) => {
        if (typeof value !== "string" || value.length > 193) {
            throw new Error("SDK identity required");
        }
        return value;
    };
    const bridge = async (method: string, args: unknown[], signal: AbortSignal): Promise<unknown> => {
        signal.throwIfAborted();
        if (++calls > 80 || JSON.stringify(args).length > 128000) {
            throw new Error("SDK call budget exceeded");
        }
        const caller = await actor();
        const context = {
            siteId: gateway.siteId,
            actor: {
                kind: "provider" as const,
                installationId: caller.installationId,
                credentialFingerprint: caller.credentialFingerprint,
            },
            signal,
        };
        if (method === "contracts") {
            return catalogue.contracts((args[0] ?? {}) as ClientCatalogueRequest, context);
        }
        if (method === "search") {
            return catalogue.read({ ...object(args[1] ?? {}), query: identity(args[0] ?? "") }, context);
        }
        if (method === "discover") {
            return catalogue.read(object(args[0] ?? {}), context);
        }
        if (method === "describe" || method === "help") {
            const item = (
                await catalogue.read(
                    { contractId: identity(args[0]), capabilityId: identity(args[1]), includeInput: true },
                    context,
                )
            ).items[0];
            return method === "describe" && item?.definitionJson
                ? { ...JSON.parse(item.definitionJson), contractId: item.contractId, version: item.version }
                : item;
        }
        const contractId =
            method === "searchDocumentation" || method === "readDocumentation"
                ? "ulvia/cms.installations"
                : identity(args[0]);
        const capabilityId =
            method === "searchDocumentation"
                ? "documentation.search"
                : method === "readDocumentation"
                  ? "documentation.get"
                  : identity(args[1]);
        if (!["call", "searchDocumentation", "readDocumentation"].includes(method)) {
            throw new Error("Unknown SDK method");
        }
        const definition = (await catalogue.read({ contractId, capabilityId }, context)).items[0];
        if (!definition) {
            throw new Error("Capability is unavailable to this Provider");
        }
        const key = method === "call" && args[3] !== undefined ? object(args[3]).idempotencyKey : undefined;
        try {
            const result = await gateway.invoker.invoke({
                siteId: gateway.siteId,
                contractId,
                capabilityId,
                actor: caller,
                input: object(method === "call" ? (args[2] ?? {}) : args[0]),
                signal,
                ...(definition.behavior.effect === "command" && definition.behavior.idempotency === "keyed"
                    ? { idempotencyKey: key === undefined ? crypto.randomUUID() : identity(key) }
                    : {}),
            });
            if (result.kind === "binary") {
                await result.stream.cancel();
                throw new Error("This JSON SDK channel requires an admitted artifact handle for binary data");
            }
            if (result.kind !== "success") {
                throw new Error("Provider capability refused or outcome unknown");
            }
            return result.output;
        } catch (error) {
            if (definition.behavior.effect === "command") {
                uncertain = true;
            }
            throw error;
        }
    };
    return { call: bridge, uncertain: () => uncertain };
}
