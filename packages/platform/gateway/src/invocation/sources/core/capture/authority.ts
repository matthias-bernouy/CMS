import type { SourceCapabilityAuthorityRequest } from "../interfaces/invocation";
import { captureSourceInvocation } from "./invocation";
import { SourceGatewayError } from "../../errors";

const allowed = new Set([
    "instanceId",
    "siteId",
    "sourceId",
    "capabilityId",
    "actor",
    "bindingId",
    "bindingTransport",
    "expectedTarget",
]);
export function captureSourceCapabilityAuthority(value: SourceCapabilityAuthorityRequest) {
    if (
        !value ||
        Object.entries(Object.getOwnPropertyDescriptors(value)).some(
            ([key, field]) => !allowed.has(key) || !("value" in field),
        )
    ) {
        throw new SourceGatewayError("invalid_input", "Invalid Source authority inspection fields");
    }
    const invocation = captureSourceInvocation({ ...value, input: {} });
    if (!invocation.expectedTarget) {
        throw new SourceGatewayError("invalid_input", "Source authority inspection requires an exact target");
    }
    return invocation;
}
