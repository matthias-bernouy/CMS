import { InMemoryPatRepository } from "@bernouy/auth";
import { ProviderIdentityAliases, InMemoryIdentityService } from "@bernouy/cms-gateway/identity";
import { CapabilityGateway } from "@bernouy/cms-gateway";
import type { GatewayActor } from "@bernouy/cms-gateway";
import { InMemoryGatewayCommandAuditStore } from "@bernouy/cms-gateway/audit";
import { createCapabilityHttpHandler } from "@bernouy/cms-gateway/http/handlers";
import { createCmsClientHandler } from "@bernouy/cms-edge/client";
import { UlviaClient } from "@bernouy/ulvia-client";
import { gatewayRoute, NOW } from "../gateway/fixtures";

export async function clientFixture(options: Parameters<typeof gatewayRoute>[0] & { echoInput?: string } = {}) {
    const route = await gatewayRoute({ ...options, access: "admin" });
    const pats = new InMemoryPatRepository();
    const owner = await pats.create({ sub: "administrator", name: "Client trial" });
    let administrator = true;
    let calls = 0;
    const keys: (string | undefined)[] = [];
    const inputs: Readonly<Record<string, unknown>>[] = [];
    const gateway = new CapabilityGateway({
        routes: {
            resolve: async (_site, contractId) =>
                contractId === route.release.admission.release.contractId ? route : null,
            isCurrent: async () => true,
        },
        authorize: async () => administrator,
        identities: new ProviderIdentityAliases(new InMemoryIdentityService()),
        now: () => NOW,
        commandAudit: new InMemoryGatewayCommandAuditStore(),
        transport: {
            async send(request) {
                calls++;
                inputs.push({ ...request.input });
                keys.push(request.idempotencyKey);
                return options.binary
                    ? { stream: new Blob(["image"]).stream(), contentType: "image/png" }
                    : options.binaryInput
                      ? { output: null, status: 204 }
                      : { output: { items: [String(request.input[options.echoInput ?? "term"] ?? "found")] } };
            },
        },
    });
    const resolveActor = async (request: Request): Promise<GatewayActor> => {
        const token = request.headers.get("authorization")?.replace(/^Bearer /u, "");
        const principal = token ? await pats.verify(token) : null;
        return principal
            ? { kind: administrator ? "administrator" : "user", subjectId: principal.sub }
            : { kind: "anonymous" };
    };
    const catalogue = createCmsClientHandler({ resolveActor, contracts: async () => [route.release.admission] });
    const invoke = createCapabilityHttpHandler({ invoker: gateway, siteId: "site-a", basePath: "", resolveActor });
    const server = Bun.serve({
        hostname: "127.0.0.1",
        port: 0,
        fetch(request) {
            return new URL(request.url).pathname.startsWith("/.cms/client/") ? catalogue(request) : invoke(request);
        },
    });
    const client = new UlviaClient({ origin: server.url.origin, token: () => owner.token });
    return {
        client,
        route,
        pats,
        owner,
        origin: server.url.origin,
        keys,
        inputs,
        calls: () => calls,
        demote: () => {
            administrator = false;
        },
        close: () => server.stop(true),
    };
}
