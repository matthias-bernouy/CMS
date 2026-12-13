import { isResourceId } from "@bernouy/resource-identity";
import { matchPathTemplate, compileHttpBinding } from "@bernouy/ulvia-sources/language/bindings";
import type { GatewayHttpRoute } from "cms-gateway/invocation/http/route/interfaces";
import type { SourceGatewayRoute } from "../../interfaces";
import { SourceGatewayError } from "../../errors";

const bindings = new WeakMap<SourceGatewayRoute["capabilities"], readonly Omit<GatewayHttpRoute, "pathValues">[]>();
export function sourceHttpTarget(request: Request, prefix: string) {
    const url = new URL(request.url);
    if (url.pathname.length > 16_384 || !url.pathname.startsWith(`${prefix}/`)) {
        throw new SourceGatewayError("invalid_route", "Request is outside the Source gateway");
    }
    const parts = url.pathname.slice(prefix.length + 1).split("/");
    let sourceId: string;
    try {
        sourceId = parts.slice(0, 2).map(decodeURIComponent).join("/");
    } catch {
        throw new SourceGatewayError("invalid_input", "Malformed Source identifier");
    }
    if (!isResourceId(sourceId) || parts.slice(0, 2).some((part) => part.includes("%"))) {
        throw new SourceGatewayError("invalid_input", "Invalid Source route identifier");
    }
    return { sourceId, path: "/" + parts.slice(2).join("/") };
}
export function sourceHttpBinding(route: SourceGatewayRoute, method: string, path: string): GatewayHttpRoute {
    let compiled = bindings.get(route.capabilities);
    if (!compiled) {
        compiled = Object.freeze(
            route.capabilities.flatMap(({ definition: capability }) =>
                capability.bindings.flatMap((binding) =>
                    binding.transport === "http"
                        ? [{ capability, bindingId: binding.id, binding: compileHttpBinding(capability, binding) }]
                        : [],
                ),
            ),
        );
        bindings.set(route.capabilities, compiled);
    }
    for (const candidate of compiled) {
        const head =
            method === "HEAD" && candidate.binding.method === "GET" && candidate.capability.output.type === "binary";
        if (candidate.binding.method !== method && !head) {
            continue;
        }
        const pathValues = matchPathTemplate(candidate.binding.path, path);
        if (pathValues) {
            return { ...candidate, pathValues };
        }
    }
    throw new SourceGatewayError("invalid_route", "Selected Source has no matching HTTP binding");
}

/** These headers are caller expectations, never an identity or capability grant. */
export function sourceHttpExpectedPin(request: Request, route: SourceGatewayRoute, machine: boolean) {
    const version = request.headers.get("x-ulvia-source-version");
    const digest = request.headers.get("x-ulvia-source-digest");
    if (!machine && version === null && digest === null) {
        return;
    }
    if (version !== route.requested.version || digest !== route.requested.digest) {
        throw new SourceGatewayError("stale_route", "Caller Source API pin disagrees with the current selection");
    }
}
