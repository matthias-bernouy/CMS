import { compactSignature, collectionTerms } from "./signature";
import { ClientCatalogueError } from "./error";
export { ClientCatalogueError } from "./error";
import { searchCatalogue } from "./search";
import { pageItems } from "./pagination";
import type { CapabilityDefinition } from "@bernouy/ulvia-sources/language";
import type { ClientCatalogueOptions, ClientCatalogueRequest, ClientContext } from "./interfaces";

/** A bounded metadata projection. Actual calls retain ordinary HTTP authorization. */
export class CapabilityClientCatalogue {
    constructor(private readonly options: ClientCatalogueOptions) {}

    async read(input: ClientCatalogueRequest, context: ClientContext) {
        const limit = input.limit ?? (input.includeInput ? 3 : 20);
        if (
            !Number.isSafeInteger(limit) ||
            limit < 1 ||
            limit > 50 ||
            (input.includeInput !== undefined && typeof input.includeInput !== "boolean") ||
            (input.includeInput && limit > 5) ||
            (input.query?.length ?? 0) > 2048 ||
            (input.cursor?.length ?? 0) > 80 ||
            (input.contractId?.length ?? 0) > 193 ||
            (input.capabilityId?.length ?? 0) > 128 ||
            (input.capabilityId && !input.contractId)
        ) {
            throw new ClientCatalogueError("invalid_input", 400);
        }
        const contracts = await this.options.contracts(context, input.contractId);
        if (contracts.length > 256) {
            throw new ClientCatalogueError("catalogue_too_large", 503);
        }
        const identity = contracts.map(({ release, digest }) => [release.contractId, digest]).sort();
        const all = contracts.flatMap(({ release, digest }) =>
            release.capabilities.filter(clientCapability).map((capability) => ({ release, digest, capability })),
        );
        if (all.length > 4096) {
            throw new ClientCatalogueError("catalogue_too_large", 503);
        }
        const entries = all
            .filter(
                ({ release, capability }) =>
                    (!input.contractId || release.contractId === input.contractId) &&
                    (!input.capabilityId || capability.id === input.capabilityId),
            )
            .sort((left, right) =>
                `${left.release.contractId}/${left.capability.id}`.localeCompare(
                    `${right.release.contractId}/${right.capability.id}`,
                    "en",
                ),
            );
        const page = await pageItems(
            searchCatalogue(
                entries,
                input.query,
                ({ release, capability }) =>
                    `${release.contractId} ${release.name} ${capability.id} ${capability.description ?? ""}`,
                ({ release, capability }) => [
                    release.contractId,
                    capability.id,
                    `${release.contractId}/${capability.id}`,
                    ...(input.includeInput ? collectionTerms(capability) : []),
                ],
            ),
            input.includeInput ? { schemaSearch: 2, releases: identity } : identity,
            { ...input, limit },
        );
        return {
            ...page,
            items: page.items.map(({ release, digest, capability }) => ({
                contractId: release.contractId,
                contractName: release.name,
                version: release.version,
                releaseDigest: digest,
                id: capability.id,
                description: capability.description ?? capability.id,
                access: capability.access,
                behavior: capability.behavior,
                ...(input.includeInput || input.capabilityId
                    ? compactSignature(capability, input.includeInput ?? false)
                    : {}),
                docs: (capability.docs ?? []).map((path) => ({
                    contractId: release.contractId,
                    releaseDigest: digest,
                    path,
                })),
                ...(input.capabilityId
                    ? {
                          definitionJson: JSON.stringify({
                              ...capability,
                              mocks: undefined,
                              bindings: capability.bindings.filter(({ transport }) => transport === "http"),
                          }),
                      }
                    : {}),
            })),
        };
    }

    async contracts(input: ClientCatalogueRequest, context: ClientContext) {
        const contracts = await this.options.contracts(context);
        if (contracts.length > 256 || input.capabilityId || input.contractId || input.query) {
            throw new ClientCatalogueError("invalid_input", 400);
        }
        const items = contracts
            .map(({ release, digest }) => ({
                contractId: release.contractId,
                name: release.name,
                version: release.version,
                releaseDigest: digest,
                description: release.description ?? "",
                capabilityCount: release.capabilities.filter(clientCapability).length,
            }))
            .sort((left, right) => left.contractId.localeCompare(right.contractId, "en"));
        return pageItems(
            items,
            items.map(({ contractId, releaseDigest }) => [contractId, releaseDigest]),
            input,
        );
    }
}

function clientCapability(capability: CapabilityDefinition): boolean {
    return (
        !capability.id.startsWith("gateway.") &&
        !capability.responseEffects?.length &&
        capability.bindings.some(({ transport }) => transport === "http")
    );
}
