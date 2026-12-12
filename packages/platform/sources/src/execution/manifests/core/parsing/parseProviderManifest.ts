import { parseSource } from "./parseSource";
import {
    assertIJson,
    canonicalizeIJson,
    deepFreeze,
    parseStrictJson,
    resourcePublisher,
} from "@bernouy/ulvia-sources/language/protocol";
import { isVersionRangeSubset } from "@bernouy/ulvia-sources/language/compatibility";
import { translateContractError } from "../protocol/contractErrors";
import { ProviderManifestValidationError } from "../protocol/errors";
import {
    DEFAULT_PROVIDER_MANIFEST_LIMITS,
    type ProviderManifestLimits,
} from "ulvia-sources/execution/manifests/core/protocol/limits";
import { expectRecord, expectString, rejectUnknownKeys } from "../protocol/values";
import type { ProviderManifest } from "../../interfaces/ProviderManifest";
import {
    parseVersionRange,
    parseSemVer,
    type VersionRange,
} from "ulvia-sources/execution/manifests/core/versioning/versionRange";
import { parseConfiguration } from "./parseConfiguration";
import { parseEndpointPolicy } from "./parseEndpoint";
import { parseResourceIdentifier } from "./identifiers";
import { parseRequirements } from "./parseRequirements";
import { parseImplementations } from "./parseImplementations";
import {
    parseCredentialSlots,
    parseDataPolicy,
    parseManifestLinks,
    parseProvenance,
    parseRecoveryPolicy,
} from "./parsePolicies";

const encoder = new TextEncoder();

export function parseProviderManifest(
    value: unknown,
    limits: Readonly<ProviderManifestLimits> = DEFAULT_PROVIDER_MANIFEST_LIMITS,
): ProviderManifest {
    try {
        assertIJson(value, limits.maxJsonDepth);
    } catch (error) {
        translateContractError(error);
    }
    const record = expectRecord(value, "$");
    rejectUnknownKeys(
        record,
        [
            "kind",
            "protocol",
            "schemaDialect",
            "providerId",
            "name",
            "links",
            "version",
            "provenance",
            "buildVersionRange",
            "endpoint",
            "configuration",
            "credentialSlots",
            "implementations",
            "requires",
            "dataPolicy",
            "recovery",
            "source",
        ],
        "$",
    );
    expectLiteral(record.kind, "provider-manifest", "$.kind");
    expectLiteral(record.protocol, "ulvia-provider/v1", "$.protocol");
    expectLiteral(record.schemaDialect, "ulvia-schema/v1", "$.schemaDialect");
    const source = parseSource(record.source);
    const recovery = parseRecoveryPolicy(record.recovery, "$.recovery");
    const links = parseManifestLinks(record.links, "$.links");
    const dataPolicy = record.dataPolicy === undefined ? undefined : parseDataPolicy(record.dataPolicy, "$.dataPolicy");
    const manifest: ProviderManifest = {
        ...(source ? { source } : {}),
        kind: "provider-manifest",
        protocol: "ulvia-provider/v1",
        schemaDialect: "ulvia-schema/v1",
        providerId: parseResourceIdentifier(record.providerId, "$.providerId"),
        name: expectString(record.name, "$.name", 128),
        ...(links ? { links } : {}),
        version: parseSemVer(record.version, "$.version"),
        provenance: parseProvenance(record.provenance, "$.provenance"),
        buildVersionRange: parseBuildVersionRange(record.buildVersionRange),
        endpoint: parseEndpointPolicy(record.endpoint, "$.endpoint", limits.maxAllowedOrigins),
        configuration: parseConfiguration(record.configuration, "$.configuration"),
        credentialSlots: parseCredentialSlots(record.credentialSlots, "$.credentialSlots", limits.maxCredentialSlots),
        requires: parseRequirements(record.requires, "$.requires", limits.maxRequirementsPerImplementation),
        implementations: parseImplementations(
            record.implementations,
            "$.implementations",
            limits.maxImplementations,
            limits.maxRequirementsPerImplementation,
        ),
        ...(dataPolicy ? { dataPolicy } : {}),
        ...(recovery ? { recovery } : {}),
    };
    if (source && (source.sourceId !== manifest.providerId || source.version !== manifest.version)) {
        throw new ProviderManifestValidationError(
            "invalid_manifest",
            "Source projection identity mismatch",
            "$.source",
        );
    }
    if (resourcePublisher(manifest.providerId) !== manifest.provenance.publisherId) {
        throw new ProviderManifestValidationError(
            "invalid_manifest",
            "resource namespace must match publisherId",
            "$.provenance.publisherId",
        );
    }
    assertCanonicalSize(manifest, limits);
    return deepFreeze(manifest) as ProviderManifest;
}

function parseBuildVersionRange(value: unknown): VersionRange {
    const path = "$.buildVersionRange";
    const range = parseVersionRange(value, path);
    // This target is empty: stable versions start at 0.0.0 and prereleases require explicit opt-in.
    if (isVersionRangeSubset(range, "<0.0.0")) {
        throw new ProviderManifestValidationError("invalid_manifest", "must accept at least one build version", path);
    }
    return range;
}

function assertCanonicalSize(manifest: ProviderManifest, limits: Readonly<ProviderManifestLimits>): void {
    let canonicalJson: string;
    try {
        canonicalJson = canonicalizeIJson(manifest, limits.maxJsonDepth);
    } catch (error) {
        translateContractError(error);
    }
    if (encoder.encode(canonicalJson).byteLength > limits.maxDocumentBytes) {
        throw new ProviderManifestValidationError(
            "body_limit_exceeded",
            `canonical manifest exceeds ${limits.maxDocumentBytes} bytes`,
        );
    }
}

export function parseProviderManifestJson(
    input: string | Uint8Array,
    limits: Readonly<ProviderManifestLimits> = DEFAULT_PROVIDER_MANIFEST_LIMITS,
): ProviderManifest {
    let value: unknown;
    try {
        value = parseStrictJson(input, limits.maxDocumentBytes, limits.maxJsonDepth);
    } catch (error) {
        translateContractError(error);
    }
    return parseProviderManifest(value, limits);
}

function expectLiteral(value: unknown, literal: string, path: string): void {
    if (value !== literal) {
        throw new ProviderManifestValidationError("invalid_manifest", `must be ${JSON.stringify(literal)}`, path);
    }
}
