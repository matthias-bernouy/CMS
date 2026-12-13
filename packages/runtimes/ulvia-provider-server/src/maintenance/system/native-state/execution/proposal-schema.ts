import { z } from "@bernouy/ulvia-sdk";
import { isResourceId } from "@bernouy/ulvia-sources/language/protocol";
import {
    parseSourceReference,
    parseSourceSelections,
    parseSourceCapabilityGrants,
    assertSourceScope,
} from "@bernouy/ulvia-sources/runtime";
import type { OfficialSourceStateProposal } from "../interfaces";

const id = z
    .string()
    .min(1)
    .max(128)
    .regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]*$/u);
const resource = z.string().max(193).refine(isResourceId);
const pin = z.unknown().transform((value) => parseSourceReference(value));
const checksum = z.string().regex(/^sha256:[a-f0-9]{64}$/u);
const credential = z.string().regex(/^\$\{[A-Z][A-Z0-9_]{0,127}\}$/u);
const date = z.iso.datetime({ offset: true });
const endpoint = z
    .string()
    .max(2048)
    .refine((value) => {
        try {
            const url = new URL(value);
            return ["http:", "https:"].includes(url.protocol) && url.origin === value;
        } catch {
            return false;
        }
    });
const capabilityId = z
    .string()
    .max(128)
    .regex(/^[a-z][a-z0-9]*(?:[.-][a-z][a-z0-9]*)*$/u);
const selection = z.strictObject({
    instanceId: id,
    siteId: id,
    sourceId: resource,
    version: z.string().max(64),
    digest: checksum,
    installationId: id,
});
const candidate = z.strictObject({
    instanceId: id,
    siteId: id,
    id,
    authorityId: resource,
    accountId: id,
    runtimeInstanceId: id,
    endpoint,
    source: pin,
    credentialRef: credential,
    gatewayCredentialRef: credential,
    // This versioned known-official recipe supports the shipped empty configuration only.
    configuration: z.strictObject({}),
});
const authority = z.strictObject({
    sources: z
        .array(
            z.strictObject({
                source: pin,
                installationId: id,
                authorityId: resource,
                runtimeInstanceId: id,
                accountId: id,
                endpoint,
            }),
        )
        .max(128),
    capabilities: z
        .array(
            z.strictObject({
                source: pin,
                requested: pin,
                owner: pin,
                installationId: id,
                capabilityId,
                effect: z.enum(["query", "command"]),
                sensitive: z.boolean(),
                access: z.enum(["public", "authenticated", "admin"]),
            }),
        )
        .max(8192),
    machine: z.array(z.strictObject({ source: z.int().min(0).max(127), target: z.int().min(0).max(8191) })).max(1024),
    delegated: z
        .array(z.strictObject({ source: z.int().min(0).max(8191), target: z.int().min(0).max(8191) }))
        .max(1024),
});
const schema = z.strictObject({
    format: z.literal("ulvia-official-source-state-proposal/v1"),
    instanceId: id,
    siteId: id,
    expectedSnapshotDigest: checksum,
    installations: z.array(z.strictObject({ candidate, status: z.literal("enabled"), createdAt: date })).max(128),
    selections: z.array(selection).max(128),
    grants: z.unknown().transform((value) => parseSourceCapabilityGrants(value)),
    authority,
    retired: z.array(resource).max(128),
    runtimeReadiness: z.literal("not-evaluated"),
});
export function parseOfficialSourceStateProposal(value: unknown): OfficialSourceStateProposal {
    const parsed = schema.parse(value);
    for (const entry of parsed.installations) {
        assertSourceScope(entry.candidate, parsed);
    }
    for (const edge of parsed.authority.machine) {
        if (edge.source >= parsed.authority.sources.length || edge.target >= parsed.authority.capabilities.length) {
            throw new Error("SYSTEM_SOURCE_STATE_INTENT_AUTHORITY_INVALID");
        }
    }
    for (const edge of parsed.authority.delegated) {
        if (
            edge.source >= parsed.authority.capabilities.length ||
            edge.target >= parsed.authority.capabilities.length
        ) {
            throw new Error("SYSTEM_SOURCE_STATE_INTENT_AUTHORITY_INVALID");
        }
    }
    return {
        ...parsed,
        selections: parseSourceSelections(parsed, parsed.selections),
        grants: parseSourceCapabilityGrants(parsed.grants),
    };
}
