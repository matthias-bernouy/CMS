export { assertIJson, canonicalIJsonBytes, canonicalizeIJson } from "ulvia-sources/language/core/protocol/canonical";
export { parseStrictJson } from "ulvia-sources/language/core/protocol/json";
export { deepFreeze } from "ulvia-sources/language/core/protocol/values";
export { catalogueRevision } from "ulvia-sources/language/core/protocol/revision";
export {
    assertResourceId,
    isResourceId,
    isResourceNamespace,
    resourceName,
    resourcePublisher,
    resourceRuntimeNamespace,
} from "ulvia-sources/language/core/parsing/resources";
export {
    parseCapabilityOperationHandle,
    type CapabilityOperationHandle,
} from "ulvia-sources/language/core/protocol/operation";
export { MAX_CAPABILITY_JSON_BYTES, MAX_CAPABILITY_JSON_DEPTH } from "ulvia-sources/language/core/protocol/limits";
