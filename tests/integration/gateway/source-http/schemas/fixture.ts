import type { SourceSchemaVersions } from "@bernouy/cms-gateway/source";
import { parseSchemaDescriptor, schemaDescriptorWire } from "@bernouy/ulvia-sources/language/resolution";

export function descriptor(changed = false) {
    return parseSchemaDescriptor(
        schemaDescriptorWire({
            resourceId: "contact",
            version: "1",
            fields: [],
            schema: {
                type: "object",
                properties: { email: changed ? { type: "boolean" } : { type: "string", maxLength: 64 } },
                required: ["email"],
            },
        }),
    );
}
export function schemaSeal(): Parameters<SourceSchemaVersions["seal"]>[0] {
    const source = { sourceId: "example/forms", version: "1.0.0", digest: `sha256:${"a".repeat(64)}` };
    return {
        instanceId: "cms:seals",
        siteId: "default",
        actor: { kind: "anonymous" },
        target: {
            source,
            requested: source,
            owner: { ...source, sourceId: "example/forms-api" },
            capabilityId: "forms.describe",
            authorityId: "example/retained-authority",
            installationId: "retained-installation",
            authorityDigest: `sha256:${"b".repeat(64)}`,
            runtimeInstanceId: "runtime:forms",
            accountId: "forms-account",
            endpoint: "https://forms.example",
        },
        descriptor: descriptor(),
    };
}
export const sealScope = { instanceId: "cms:seals", siteId: "default" };
