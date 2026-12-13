import { HttpGatewayTransport } from "@bernouy/cms-gateway/http";
import type { GatewayHttpNetwork } from "@bernouy/cms-gateway/http";
import type { GatewayTransport, GatewayTransportRequest } from "@bernouy/cms-gateway";
/** Response budgets do not extend signed authority or bypass source/owner authorization. */
export function providerResponseTimeout(
    request: Pick<
        GatewayTransportRequest,
        "release" | "capability" | "sourceInstallationId" | "sourceCredentialFingerprint"
    >,
): number {
    return request.sourceInstallationId &&
        request.sourceCredentialFingerprint &&
        request.release.contractId === "ulvia/sandbox" &&
        request.capability.behavior.effect === "command" &&
        request.capability.behavior.execution === "sync" &&
        [
            "workspaces.create",
            "workspaces.resume",
            "workspaces.suspend",
            "workspaces.recover",
            "workspaces.delete",
        ].includes(request.capability.id)
        ? 360_000
        : 15_000;
}
export function providerGatewayTransport(network: GatewayHttpNetwork): GatewayTransport {
    const ordinary = new HttpGatewayTransport({ network });
    const workspace = new HttpGatewayTransport({ network, firstByteTimeoutMs: 360_000 });
    const selected = (request: GatewayTransportRequest) =>
        providerResponseTimeout(request) === 360_000 ? workspace : ordinary;
    return {
        send: (request) => selected(request).send(request),
        sendForGateway: (request) => selected(request).sendForGateway(request),
    };
}
