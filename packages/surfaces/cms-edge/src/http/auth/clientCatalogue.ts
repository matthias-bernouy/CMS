import { CapabilityClientCatalogue, ClientCatalogueError } from "@bernouy/cms-gateway/client";
import type { ClientCatalogueOptions } from "@bernouy/cms-gateway/client";
import type { GatewayActor } from "@bernouy/cms-gateway";

/** Discovery is an HTTP representation of admitted metadata, never an invocation bypass. */
export function createCmsClientHandler(
    options: ClientCatalogueOptions & {
        resolveActor(request: Request): Promise<GatewayActor>;
    },
) {
    const catalogue = new CapabilityClientCatalogue(options);
    return async (request: Request): Promise<Response> => {
        try {
            if (request.method !== "GET") {
                return new Response(null, { status: 405, headers: { allow: "GET" } });
            }
            const actor = await options.resolveActor(request);
            if (actor.kind !== "administrator") {
                return Response.json(
                    { failure: { code: "not_authorized", retryable: false } },
                    {
                        status: actor.kind === "anonymous" ? 401 : 403,
                        headers: { "cache-control": "private, no-store" },
                    },
                );
            }
            const params = new URL(request.url).searchParams;
            const names = ["contractId", "capabilityId", "query", "cursor", "limit", "includeInput"];
            if ([...params.keys()].some((key) => !names.includes(key) || params.getAll(key).length !== 1)) {
                throw new ClientCatalogueError("invalid_input", 400);
            }
            const input = Object.fromEntries(params);
            if (input.includeInput !== undefined && !["true", "false"].includes(input.includeInput)) {
                throw new ClientCatalogueError("invalid_input", 400);
            }
            const read = new URL(request.url).pathname.endsWith("/contracts")
                ? catalogue.contracts.bind(catalogue)
                : catalogue.read.bind(catalogue);
            const result = await read(
                {
                    ...input,
                    includeInput: input.includeInput === undefined ? undefined : input.includeInput === "true",
                    ...(input.limit !== undefined ? { limit: Number(input.limit) } : {}),
                },
                { siteId: "default", actor, signal: request.signal },
            );
            return Response.json(result, { headers: { "cache-control": "private, no-store" } });
        } catch (error) {
            return Response.json(
                {
                    failure: {
                        code: error instanceof ClientCatalogueError ? error.code : "catalogue_unavailable",
                        retryable: !(error instanceof ClientCatalogueError) || error.status >= 500,
                    },
                },
                {
                    status: error instanceof ClientCatalogueError ? error.status : 503,
                    headers: { "cache-control": "private, no-store" },
                },
            );
        }
    };
}
