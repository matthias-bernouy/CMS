import { expect, test } from "bun:test";
import { signSourceInvocationToken } from "@bernouy/cms-gateway/source/protocol";
import type { NodeSourceHttpNetworkOptions } from "@bernouy/cms-gateway/source/node";
import { NOW, SECRET, sourceExchangeFixture } from "../../../../packages/platform/gateway/tests/http/sources/fixture";
import { nativeSourceNetwork } from "../../../../packages/runtimes/ulvia-provider-server/src/runtime/gateway/native/sources/host/network";

test("the native Agent host dials its own bridge only for the exact HTTP origin and keeps lease checks", async () => {
    const { exchange } = await sourceExchangeFixture();
    const origin = "http://ulvia-provider:5103";
    const address = "10.253.10.1";
    const log: string[] = [];
    const options: NodeSourceHttpNetworkOptions = {
        allowPrivateAddresses: true,
        nowSeconds: () => NOW,
        resolveAddresses: async (name) => {
            log.push("dns " + name);
            return [{ address: "172.19.0.2", family: 4 }];
        },
        authorize: async (request) => {
            log.push("lease " + request.origin);
            return { token: signSourceInvocationToken(SECRET, request.claims) };
        },
        sendPinned: async (request) => {
            expect(request.headers.authorization).toStartWith("Bearer ");
            log.push("send " + request.url.origin + " " + request.address.address);
            return Response.json(true);
        },
    };
    const network = nativeSourceNetwork(options, { origin, address });
    await network.exchange({ ...exchange, origin });
    expect(log.splice(0)).toEqual(["lease " + origin, "send " + origin + " " + address]);
    for (const other of ["http://ulvia-provider:5104", "http://other-provider:5103", "https://ulvia-provider:5103"]) {
        await network.exchange({ ...exchange, origin: other });
        expect(log.splice(0)).toEqual([
            "dns " + new URL(other).hostname,
            "lease " + other,
            "send " + other + " 172.19.0.2",
        ]);
    }
    for (const host of ["127.0.0.1", "0.0.0.0", "::", "::1", "localhost"]) {
        await nativeSourceNetwork(options, { origin, address: host }).exchange({ ...exchange, origin });
        expect(log.splice(0)).toEqual(["dns ulvia-provider", "lease " + origin, "send " + origin + " 172.19.0.2"]);
    }
    const restricted = nativeSourceNetwork({ ...options, allowPrivateAddresses: false }, { origin, address });
    await expect(restricted.exchange({ ...exchange, origin })).rejects.toThrow();
    expect(log).toEqual([]);
});
