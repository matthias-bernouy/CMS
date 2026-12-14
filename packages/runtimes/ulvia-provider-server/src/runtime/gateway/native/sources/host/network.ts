import { isIP } from "node:net";
import { NodeSourceHttpNetwork } from "@bernouy/cms-gateway/source/node";
import type { NodeSourceHttpNetworkOptions } from "@bernouy/cms-gateway/source/node";
import type { SourceHttpNetwork } from "@bernouy/cms-gateway/source/http";
import type { NativeSourceGatewayOptions } from "../interfaces";

/** A host process can own a bridge address while its public name exists only inside Docker. */
export function localHttpListener(origin: string, address: string) {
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
        return null;
    }
    return {
        origin: self.origin,
        resolveAddresses: async () => [{ address, family: family === 6 ? (6 as const) : (4 as const) }],
    };
}

/** Override DNS only for the exact local origin. Both paths retain the address policy and signed lease broker. */
export function nativeSourceNetwork(
    options: NodeSourceHttpNetworkOptions,
    listener?: NativeSourceGatewayOptions["listener"],
): SourceHttpNetwork {
    const external = new NodeSourceHttpNetwork(options);
    const self = listener && localHttpListener(listener.origin, listener.address);
    if (!self) {
        return external;
    }
    const local = new NodeSourceHttpNetwork({ ...options, resolveAddresses: self.resolveAddresses });
    return { exchange: (request) => (request.origin === self.origin ? local : external).exchange(request) };
}
