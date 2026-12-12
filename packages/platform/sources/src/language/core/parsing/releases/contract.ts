import { parseCapabilityFields, validateResponseEffectAuthority } from "./fields";
import { validateSchemaResolvers } from "ulvia-sources/language/core/language/resolution/admission";
import { resourcePublisher } from "../resources";
import { assertIJson, canonicalIJsonBytes } from "../../protocol/canonical";
import { ReleaseValidationError } from "../../protocol/errors";
import { parseStrictJson } from "../../protocol/json";
import { DEFAULT_RELEASE_LIMITS, type ReleaseLimits } from "../../protocol/limits";
import { deepFreeze, expectRecord, expectString, rejectUnknownKeys } from "../../protocol/values";
import type { ContractRelease } from "../../../interfaces/ContractRelease";
import {
    parsePublisherIdentifier,
    parseResourceIdentifier,
    parseSemVer,
} from "ulvia-sources/language/core/parsing/identifiers";

export function parseContractRelease(
    value: unknown,
    limits: Readonly<ReleaseLimits> = DEFAULT_RELEASE_LIMITS,
): ContractRelease {
    assertIJson(value, limits.maxJsonDepth);
    const record = expectRecord(value, "$", "invalid_contract");
    rejectUnknownKeys(
        record,
        [
            "kind",
            "protocol",
            "schemaDialect",
            "contractId",
            "name",
            "description",
            "extends",
            "version",
            "publisherId",
            "catalogue",
            "capabilities",
            "events",
            "fixtureAssets",
            "documentation",
        ],
        "$",
        "invalid_contract",
    );
    expectLiteral(record.kind, "contract", "$.kind");
    expectLiteral(record.protocol, "ulvia-provider/v1", "$.protocol");
    expectLiteral(record.schemaDialect, "ulvia-schema/v1", "$.schemaDialect");
    const { capabilities, events, fixtureAssets, documentation, description, catalogue } = parseCapabilityFields(
        record,
        limits,
        record.extends !== undefined,
    );
    const contractId = parseResourceIdentifier(record.contractId, "$.contractId");
    const parent = parseParentReference(record.extends, contractId);
    // Parent capabilities are available only when the exact lineage is resolved.
    validateDeprecationReferences(capabilities, Boolean(parent));
    const release: ContractRelease = {
        kind: "contract",
        protocol: "ulvia-provider/v1",
        schemaDialect: "ulvia-schema/v1",
        contractId,
        name: expectString(record.name, "$.name", "invalid_contract", 128),
        ...(description ? { description } : {}),
        ...(parent ? { extends: parent } : {}),
        version: parseSemVer(record.version, "$.version"),
        publisherId: parsePublisherIdentifier(record.publisherId, "$.publisherId"),
        ...(catalogue ? { catalogue } : {}),
        capabilities,
        ...(events === undefined ? {} : { events }),
        ...(documentation === undefined ? {} : { documentation }),
        ...(fixtureAssets === undefined ? {} : { fixtureAssets }),
    };
    if (resourcePublisher(contractId) !== release.publisherId) {
        throw new ReleaseValidationError(
            "invalid_contract",
            "resource namespace must match publisherId",
            "$.publisherId",
        );
    }
    validateResponseEffectAuthority(release, release.contractId);
    validateSchemaResolvers(release, Boolean(parent));
    if (canonicalIJsonBytes(release, limits.maxJsonDepth).byteLength > limits.maxDocumentBytes) {
        throw new ReleaseValidationError(
            "body_limit_exceeded",
            `canonical release exceeds ${limits.maxDocumentBytes} bytes`,
        );
    }
    // Retained mock literals must belong to the release, not freeze or alias caller data.
    return deepFreeze(structuredClone(release)) as ContractRelease;
}

function parseParentReference(value: unknown, contractId: string): ContractRelease["extends"] {
    if (value === undefined) {
        return undefined;
    }
    const record = expectRecord(value, "$.extends", "invalid_contract");
    rejectUnknownKeys(record, ["contractId", "version", "digest"], "$.extends", "invalid_contract");
    const parentContractId = parseResourceIdentifier(record.contractId, "$.extends.contractId");
    if (parentContractId === contractId) {
        throw new ReleaseValidationError("invalid_contract", "a contract cannot extend itself", "$.extends.contractId");
    }
    const digest = expectString(record.digest, "$.extends.digest", "invalid_contract", 71);
    if (!/^sha256:[0-9a-f]{64}$/u.test(digest)) {
        throw new ReleaseValidationError("invalid_contract", "must be a SHA-256 release digest", "$.extends.digest");
    }
    return {
        contractId: parentContractId,
        version: parseSemVer(record.version, "$.extends.version"),
        digest: digest as `sha256:${string}`,
    };
}

export function parseContractReleaseJson(
    input: string | Uint8Array,
    limits: Readonly<ReleaseLimits> = DEFAULT_RELEASE_LIMITS,
): ContractRelease {
    return parseContractRelease(parseStrictJson(input, limits.maxDocumentBytes, limits.maxJsonDepth), limits);
}

function expectLiteral(value: unknown, literal: string, path: string): void {
    if (value !== literal) {
        throw new ReleaseValidationError("invalid_contract", `must be ${JSON.stringify(literal)}`, path);
    }
}

import { validateDeprecationReferences } from ".././parseDeprecation";
