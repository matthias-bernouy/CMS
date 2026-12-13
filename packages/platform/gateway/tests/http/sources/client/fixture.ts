import type { SourceGatewayClientOptions } from "@bernouy/cms-gateway/source/node";
import type { PinnedHttpRequest } from "cms-gateway/invocation/node-http/nodeHttpRequest";
import { createSourceGatewayClient } from "@bernouy/cms-gateway/source/node";
import { sourceHttpFixture } from "../fixture";
import { connectionFixture, configuration } from "../connections/fixture";

export const RESPONSE_ID = "00000000-0000-4000-8000-000000000123";
export const clientResponse = (output: unknown = true, status = 200) =>
    Response.json(output, {
        status,
        headers: { "x-ulvia-request-id": RESPONSE_ID },
    });
export async function sourceClientFixture(override: Record<string, unknown> = {}) {
    const f = await sourceHttpFixture(override);
    const c = connectionFixture();
    const connections = c.create();
    await connections.configure(configuration());
    c.calls.read = 0;
    c.calls.write = 0;
    const sent: PinnedHttpRequest[] = [];
    const options: SourceGatewayClientOptions = {
        source: f.route.source,
        sources: f.catalogue,
        connections,
        installationId: configuration().installationId,
        resolveAddresses: async () => [{ address: "93.184.216.34", family: 4 }],
        sendPinned: async (request) => {
            sent.push(request);
            return clientResponse();
        },
        now: () => 1_000,
    };
    return {
        ...f,
        ...c,
        connections,
        sent,
        options,
        routingCalls: f.calls,
        capability: f.route.capabilities[0]!.definition,
        create: (override: Partial<SourceGatewayClientOptions> = {}) =>
            createSourceGatewayClient({ ...options, ...override }),
    };
}
