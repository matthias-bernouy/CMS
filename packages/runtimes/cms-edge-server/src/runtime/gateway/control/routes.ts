import { GatewayRouteCodec } from "@bernouy/cms-gateway/protocol";
import type { GatewayRouteSource, GatewayRoutePacket } from "@bernouy/cms-gateway/protocol";
import { satisfiesVersionRange } from "@bernouy/ulvia-sources/language/compatibility";
import type { InstallationsControlContract } from "./index";

type Invoke = (
    id: string,
    method: "POST" | "QUERY",
    path: string,
    input: unknown,
    missing?: boolean,
) => Promise<Record<string, unknown> | null>;

/** One negotiated control connection owns immutable definitions, never mutable authority or credentials. */
export class ControlRouteClient {
    private readonly codec = new GatewayRouteCodec();
    readonly supported: boolean;
    readonly compactCatalogue: boolean;
    constructor(
        private readonly invoke: Invoke,
        contract: InstallationsControlContract,
    ) {
        this.compactCatalogue = satisfiesVersionRange(contract.version, ">=1.5.0 <4.0.0");
        this.supported = satisfiesVersionRange(contract.version, ">=1.5.0 <4.0.0");
    }
    async route(contractId: string): Promise<GatewayRouteSource | null> {
        const lease = this.codec.definitions.lease();
        try {
            const packet = await this.invoke(
                "gateway.route.snapshot",
                "QUERY",
                "/gateway/route-snapshot",
                { contractId, known: lease.known },
                true,
            );
            return packet === null ? null : await this.codec.route(packet as unknown as GatewayRoutePacket, lease);
        } finally {
            lease.release();
        }
    }
}
