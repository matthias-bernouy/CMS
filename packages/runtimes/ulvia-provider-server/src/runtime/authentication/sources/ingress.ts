import { createSourceHostHandler } from "@bernouy/ulvia-provider/sources";
import { readSourceInvocationKeyId } from "@bernouy/cms-gateway/source/protocol";
import { SOURCE_RUNTIME_REPORT_PATH } from "@bernouy/ulvia-sources/runtime";
import { retainResponseResource } from "@bernouy/http-runner";
import type { Logger } from "@bernouy/logging";
import type { ProviderInstanceHost } from "../../instances/composition/ProviderInstanceHost";
import type { createSourceInstanceAuthentication } from "./index";

/** Native ingress is selected by its protocol, never by caller-supplied tenant headers. */
export function createNativeSourceIngress(options: {
    authentication: ReturnType<typeof createSourceInstanceAuthentication>;
    host: Pick<ProviderInstanceHost, "sourceRuntime" | "sourceGateway">;
    logger: Logger;
}) {
    const { authentication, host, logger } = options;
    const receiver = createSourceHostHandler({
        logger,
        authenticateInvocation: async (request) => {
            const current = await authentication.invocation(bearer(request));
            if (!current) {
                return null;
            }
            const identity = current.proof.credential.identity;
            return host.sourceRuntime(current.instance, {
                instanceId: identity.instanceId,
                siteId: identity.siteId,
                sourceId: identity.sourceId,
                installationId: identity.installationId,
            });
        },
        authenticateReport: async (request) => {
            const current = await authentication.report(bearer(request));
            if (!current) {
                return null;
            }
            const identity = current.proof.identity;
            return host.sourceRuntime(current.instance, {
                instanceId: identity.instanceId,
                siteId: identity.siteId,
                sourceId: identity.sourceId,
                installationId: identity.installationId,
            });
        },
    });
    return async (request: Request): Promise<Response | null> => {
        const path = new URL(request.url).pathname;
        if (path === SOURCE_RUNTIME_REPORT_PATH) {
            return receiver(request);
        }
        if (path === "/.cms/call" || path.startsWith("/.cms/call/")) {
            let release: (() => void) | undefined;
            try {
                const current = await authentication.returning(bearer(request));
                if (!current) {
                    return new Response(null, { status: 401 });
                }
                const lease = await host.sourceGateway(current.instance);
                release = lease.release;
                const response = await lease.resource.fetch(request);
                return retainResponseResource(response, release, request.signal);
            } catch {
                release?.();
                logger.error("source.gateway.request.failed", {});
                return new Response(null, { status: 503, headers: { "cache-control": "no-store" } });
            }
        }
        try {
            readSourceInvocationKeyId(bearer(request));
        } catch {
            return null;
        }
        return receiver(request);
    };
}
function bearer(request: Request) {
    const value = request.headers.get("authorization");
    return value?.startsWith("Bearer ") ? value.slice(7) : "";
}
