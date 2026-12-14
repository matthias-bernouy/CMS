import { NodeGatewayHttpNetwork } from "@bernouy/cms-gateway/http/node";
import type { NodeGatewayHttpNetworkFactory } from "@bernouy/cms-gateway/http/node";
import { localHttpListener } from "../../../../gateway/native/sources/host/network";
/** Keep logical origins and the shared address policy. A Docker hostname must never be rebound to loopback. */
export function selfProviderNetwork(
    origin: string,
    address = "127.0.0.1",
    create: NodeGatewayHttpNetworkFactory = (options) => new NodeGatewayHttpNetwork(options),
): NodeGatewayHttpNetworkFactory {
    const self = localHttpListener(origin, address);
    if (!self) {
        return create;
    }
    return (options) => {
        const external = create(options);
        const local = create({
            ...options,
            resolveAddresses: self.resolveAddresses,
        });
        return { exchange: (request) => (request.origin === self.origin ? local : external).exchange(request) };
    };
}
