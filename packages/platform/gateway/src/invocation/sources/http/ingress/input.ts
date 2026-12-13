import type { GatewayHttpRoute } from "cms-gateway/invocation/http/route/interfaces";
import { readBindingInput } from "cms-gateway/invocation/http/route/input";

export class SourceHttpBodyTimeout extends Error {
    constructor() {
        super("Native Source HTTP JSON body deadline exceeded");
    }
}
/** Bound JSON preparation time; binary bodies keep their admitted streaming transport lifecycle. */
export async function readSourceHttpInput(request: Request, route: GatewayHttpRoute, timeoutMs: number) {
    if (route.binding.body?.kind !== "json") {
        return readBindingInput(request, route);
    }
    const abort = new AbortController();
    const onAbort = () => abort.abort(request.signal.reason);
    request.signal.addEventListener("abort", onAbort, { once: true });
    if (request.signal.aborted) {
        onAbort();
    }
    const timer = setTimeout(() => abort.abort(new SourceHttpBodyTimeout()), timeoutMs);
    try {
        return await readBindingInput(request, route, abort.signal);
    } catch (error) {
        if (abort.signal.reason instanceof SourceHttpBodyTimeout) {
            throw abort.signal.reason;
        }
        throw error;
    } finally {
        clearTimeout(timer);
        request.signal.removeEventListener("abort", onAbort);
    }
}
