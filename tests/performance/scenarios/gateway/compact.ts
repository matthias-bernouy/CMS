import { GatewayRouteCodec } from "@bernouy/cms-gateway/protocol";
import type { GatewayRoutePacket } from "@bernouy/cms-gateway/protocol";
import { assertCondition, requireRecord } from "../queries/types";
import { assertGatewayScope } from "./context";
import type { GatewayContext } from "./context";
import type { PreparedSample } from "../../harness/execution/samples";

/** Fresh definitions are measured; reference-only replay and refusals are additional postconditions. */
export async function prepareCompactGateway(context: GatewayContext, capability: string): Promise<PreparedSample> {
    assertCondition(capability === "gateway.route.snapshot");
    const input = { contractId: context.content.release.contractId, known: [] };
    let captured: unknown;
    const assert = (output: unknown) => {
        const packet = requireRecord(output);
        assertCondition(Array.isArray(packet.definitions) && packet.definitions.length > 0);
        assertCondition(typeof packet.snapshot === "string");
        captured = output;
    };
    const codec = new GatewayRouteCodec();
    const decode = async (output: unknown) => {
        const lease = codec.definitions.lease();
        try {
            const { route } = await codec.route(output as GatewayRoutePacket, lease);
            assertGatewayScope(route as unknown as Record<string, unknown>, context.environment.stack.instanceId);
            assertCondition(route.requestedRelease.admission.digest === context.content.release.digest);
        } finally {
            lease.release();
        }
    };
    return {
        async send() {
            return (await context.call(capability, input, assert)).observation;
        },
        async verify() {
            await decode(captured);
            await context.unauthorized(capability, input);
            const lease = codec.definitions.lease();
            let warm: unknown;
            try {
                warm = await context.checked(capability, { ...input, known: lease.known });
            } finally {
                lease.release();
            }
            assertCondition((requireRecord(warm).definitions as unknown[]).length === 0);
            await decode(warm);
            await context.refused(capability, { ...input, contractId: "performance/missing-contract" }, [404]);
            await decode(await context.checked(capability, input));
        },
    };
}
