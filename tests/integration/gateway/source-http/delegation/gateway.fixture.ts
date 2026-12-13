import { createSourceHttpHandler } from "@bernouy/cms-gateway/source/http";
import type { SourceHttpHandlerOptions } from "@bernouy/cms-gateway/source/http";
import type { SourceGatewayActor } from "@bernouy/cms-gateway/source";

/** Test-owned authenticated ingress; production composition must resolve current scoped credentials. */
export function nativeGatewayServer(
    options: Omit<SourceHttpHandlerOptions, "authenticate">,
    credentials: ReadonlyMap<string, SourceGatewayActor>,
) {
    const fetch = createSourceHttpHandler({
        ...options,
        authenticate: async (request) => {
            const authorization = request.headers.get("authorization");
            const actor = authorization?.startsWith("Bearer ") ? credentials.get(authorization.slice(7)) : undefined;
            return actor ? { actor } : null;
        },
    });
    const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch });
    return { origin: `http://127.0.0.1:${server.port}`, close: () => server.stop(true) };
}
