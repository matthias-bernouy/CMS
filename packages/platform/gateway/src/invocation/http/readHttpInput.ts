import { MAX_CAPABILITY_JSON_DEPTH, parseStrictJson } from "@bernouy/ulvia-sources/language/protocol";
import { GatewayError } from "cms-gateway/invocation/core/GatewayError";
import { MAX_GATEWAY_JSON_BYTES } from "cms-gateway/invocation/core/snapshotInvocation";
import { readBounded } from "./transport/readBounded";

/** Reads the caller's input envelope without trusting content length or JSON.parse defaults. */
export async function readGatewayHttpInput(request: Request, signal = request.signal): Promise<unknown> {
    const contentType = request.headers.get("content-type")?.split(";", 1)[0]?.trim().toLowerCase();
    if (contentType !== "application/json") {
        void request.body?.cancel().catch(() => undefined);
        throw new GatewayError("invalid_input", "capability input must be JSON");
    }
    if (!request.body) {
        throw new GatewayError("invalid_input", "capability input is required");
    }
    try {
        const bytes = await readBounded(request, MAX_GATEWAY_JSON_BYTES, signal);
        return parseStrictJson(bytes, MAX_GATEWAY_JSON_BYTES, MAX_CAPABILITY_JSON_DEPTH);
    } catch {
        throw new GatewayError("invalid_input", "capability input is not bounded interoperable JSON");
    }
}
