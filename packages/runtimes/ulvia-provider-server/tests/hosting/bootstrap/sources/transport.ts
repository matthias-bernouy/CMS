import { NodeGatewayHttpNetwork } from "@bernouy/cms-gateway/http/node";
import type { NodeGatewayHttpNetworkFactory } from "@bernouy/cms-gateway/http/node";
import { HostedTransport } from "../../../../src/runtime/instances/system/hosting/transport/HostedTransport";

/** Retain the approved loopback identity while dialing a dedicated ephemeral test listener. */
export function sourceTestTransport() {
    const reservation = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response(null) });
    const port = reservation.port!;
    const origin = `http://127.0.0.1:${port}`;
    const network: NodeGatewayHttpNetworkFactory = (options) =>
        new NodeGatewayHttpNetwork({
            ...options,
            sendPinned: (pinned) =>
                fetch(new URL(pinned.url.pathname + pinned.url.search, origin), {
                    method: pinned.method,
                    headers: pinned.headers,
                    body: pinned.body,
                    signal: pinned.signal,
                    redirect: "manual",
                }),
        });
    class Transport extends HostedTransport {
        override readonly network = network;
    }
    const transport = new Transport(origin, { getDomain: async () => null }, { getInstance: async () => null });
    return { port, origin, network, transport, release: () => reservation.stop(true) };
}
