import { NodeGatewayHttpNetwork } from "@bernouy/cms-gateway/http/node";
import type { NodeGatewayHttpNetworkFactory } from "@bernouy/cms-gateway/http/node";
import { isIP } from "node:net";
/** Keep logical origins and the shared address policy. A Docker hostname must never be rebound to loopback. */
export function selfProviderNetwork(
    origin: string,
    address = "127.0.0.1",
    create: NodeGatewayHttpNetworkFactory = (options) => new NodeGatewayHttpNetwork(options),
): NodeGatewayHttpNetworkFactory {
    const self = new URL(origin);
    const hostname = self.hostname.replace(/^\[|\]$/gu, "");
    const family = isIP(address);
    const loopback = address === "::1" || address.startsWith("127.");
    if (
        !family ||
        self.protocol !== "http:" ||
        address === "0.0.0.0" ||
        address === "::" ||
        (isIP(hostname) && hostname !== address) ||
        (loopback && hostname !== address)
    ) {
        return create;
    }
    return (options) => {
        const external = create(options);
        const local = create({
            ...options,
            resolveAddresses: async () => [{ address, family: family === 6 ? (6 as const) : (4 as const) }],
        });
        return { exchange: (request) => (request.origin === self.origin ? local : external).exchange(request) };
    };
}
