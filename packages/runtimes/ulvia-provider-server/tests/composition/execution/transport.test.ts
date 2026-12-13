import { expect, test } from "bun:test";
import { NodeGatewayHttpNetwork } from "@bernouy/cms-gateway/http/node";
import type { NodeGatewayHttpNetworkFactory } from "@bernouy/cms-gateway/http/node";
import { selfProviderNetwork } from "../../../src/runtime/instances/composition/execution/access/loopback";
test("Docker self calls preserve private DNS while native calls pin only their exact owned origin", async () => {
    const sent: Array<{ origin: string; address: string }> = [];
    const create: NodeGatewayHttpNetworkFactory = (options) =>
        new NodeGatewayHttpNetwork({
            ...options,
            resolveAddresses: options.resolveAddresses ?? (async () => [{ address: "172.19.0.2", family: 4 }]),
            sendPinned: async (request) => {
                sent.push({ origin: request.url.origin, address: request.address.address });
                return Response.json({});
            },
        });
    const request = {
        origin: "http://ulvia-provider:5103",
        pathAndQuery: "/ulvia/report",
        method: "GET" as const,
        headers: {},
        requestId: "request",
        providerTokenRef: "token",
        authentication: { kind: "provider-control" as const },
        signal: AbortSignal.timeout(1000),
    };
    const options = {
        allowPrivateAddresses: true,
        resolveToken: async () => "private-provider-token-" + "a".repeat(32),
    };
    await selfProviderNetwork(request.origin, "127.0.0.1", create)(options).exchange(request);
    expect(sent.at(-1)?.address).toBe("172.19.0.2");
    const native = selfProviderNetwork(request.origin, "10.253.10.1", create)(options);
    await native.exchange(request);
    expect(sent.at(-1)?.address).toBe("10.253.10.1");
    await native.exchange({ ...request, origin: "http://other-provider:5103" });
    expect(sent.at(-1)?.address).toBe("172.19.0.2");
    await expect(
        selfProviderNetwork(
            request.origin,
            "127.0.0.1",
            create,
        )({ ...options, resolveAddresses: async () => [{ address: "127.0.0.1", family: 4 }] }).exchange(request),
    ).rejects.toThrow("non-public");
    expect(sent).toHaveLength(3);
});
