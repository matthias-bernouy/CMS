import type { SourceConnection } from "ulvia-sources/interfaces/SourceRelease";
import { DEFAULT_PROVIDER_MANIFEST_LIMITS } from "ulvia-sources/execution/manifests/core/protocol/limits";
import { parseBuildVersionRange } from "ulvia-sources/execution/manifests/core/versioning/versionRange";
import { parseConfiguration } from "ulvia-sources/execution/manifests/core/parsing/parseConfiguration";
import { parseEndpointPolicy } from "ulvia-sources/execution/manifests/core/parsing/parseEndpoint";
import {
    parseCredentialSlots,
    parseDataPolicy,
    parseManifestLinks,
    parseRecoveryPolicy,
} from "ulvia-sources/execution/manifests/core/parsing/parsePolicies";
import { canonicalizeIJson } from "ulvia-sources/language/core/protocol/canonical";
import { connectionRecord } from "./fields";
import { assertSourceOrigin } from "../hostname";

export function parseSourceConnection(value: unknown, hostname: string): SourceConnection | undefined {
    const record = connectionRecord(value);
    if (!record) {
        return undefined;
    }
    const limits = DEFAULT_PROVIDER_MANIFEST_LIMITS;
    const endpoint = parseEndpointPolicy(record.endpoint, "$.connection.endpoint", limits.maxAllowedOrigins);
    for (const origin of endpoint.allowedOrigins) {
        assertSourceOrigin(origin, hostname);
    }
    const links = parseManifestLinks(record.links, "$.connection.links");
    const recovery = parseRecoveryPolicy(record.recovery, "$.connection.recovery");
    const connection: SourceConnection = {
        buildVersionRange: parseBuildVersionRange(record.buildVersionRange, "$.connection.buildVersionRange"),
        configuration: parseConfiguration(record.configuration, "$.connection.configuration"),
        credentialSlots: parseCredentialSlots(
            record.credentialSlots,
            "$.connection.credentialSlots",
            limits.maxCredentialSlots,
        ),
        endpoint,
        ...(links ? { links } : {}),
        ...(recovery ? { recovery } : {}),
        ...(record.dataPolicy === undefined
            ? {}
            : { dataPolicy: parseDataPolicy(record.dataPolicy, "$.connection.dataPolicy") }),
    };
    if (
        new TextEncoder().encode(canonicalizeIJson(connection, limits.maxJsonDepth)).byteLength >
        limits.maxDocumentBytes
    ) {
        throw new TypeError("Source connection policy exceeds its byte limit");
    }
    return connection;
}
