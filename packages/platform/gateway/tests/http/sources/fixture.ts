import { SourceHttpTransport } from "@bernouy/cms-gateway/source/http";
import type { SourceTransportRequest, SourceHttpExchange } from "@bernouy/cms-gateway/source/http";
import { routingFixture } from "../../invocation/sources/fixture";

export const NOW = Date.parse("2026-12-12T00:00:01Z") / 1000;
export const SECRET = "native-source-http-test-signing-key-with-adequate-length";
export async function sourceHttpFixture(override: Record<string, unknown> = {}) {
    const f = await routingFixture();
    await f.add("example/notes", override);
    await f.review();
    const route = (await f.resolver.resolve(f.scope, "example/notes"))!;
    const request: SourceTransportRequest = {
        route,
        requestId: crypto.randomUUID(),
        capabilityId: route.capabilities[0]!.definition.id,
        bindingId: "http",
        actor: { kind: "anonymous" },
        input: {},
    };
    return { ...f, route, request };
}
export async function sourceExchangeFixture() {
    const f = await sourceHttpFixture();
    let captured!: SourceHttpExchange;
    const transport = new SourceHttpTransport({
        nowSeconds: () => NOW,
        network: {
            exchange: async (value) => {
                captured = value;
                return Response.json(true);
            },
        },
    });
    await transport.send(f.request);
    return { ...f, exchange: captured };
}
