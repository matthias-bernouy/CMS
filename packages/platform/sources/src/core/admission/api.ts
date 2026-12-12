import type { CapabilityApi } from "ulvia-sources/language/interfaces/ContractRelease";
import { DEFAULT_RELEASE_LIMITS } from "ulvia-sources/language/core/protocol/limits";
import { canonicalIJsonBytes } from "ulvia-sources/language/core/protocol/canonical";
import { expectString, rejectUnknownKeys } from "ulvia-sources/language/core/protocol/values";
import {
    parsePublisherIdentifier,
    parseResourceIdentifier,
    parseSemVer,
} from "ulvia-sources/language/core/parsing/identifiers";
import {
    parseCapabilityFields,
    validateResponseEffectAuthority,
} from "ulvia-sources/language/core/parsing/releases/fields";
import { validateDeprecationReferences } from "ulvia-sources/language/core/parsing/parseDeprecation";
import { validateSchemaResolvers } from "ulvia-sources/language/core/language/resolution/admission";
import { resourcePublisher } from "@bernouy/resource-identity";
import { assertSourceFixtures } from "./assets";

/** Parse shared capability language without manufacturing a second release identity. */
export function parseSourceApi(record: Record<string, unknown>, sourceId: string, hasParent: boolean): CapabilityApi {
    rejectUnknownKeys(
        record,
        [
            "schemaDialect",
            "name",
            "description",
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
    if (record.schemaDialect !== "ulvia-schema/v1") {
        throw new TypeError("Source requires the ulvia-schema/v1 dialect");
    }
    const fields = parseCapabilityFields(record, DEFAULT_RELEASE_LIMITS, hasParent, true);
    assertSourceFixtures(fields.fixtureAssets);
    parseResourceIdentifier(sourceId, "$.sourceId");
    const api: CapabilityApi = {
        schemaDialect: "ulvia-schema/v1",
        name: expectString(record.name, "$.name", "invalid_contract", 128),
        version: parseSemVer(record.version, "$.version"),
        publisherId: parsePublisherIdentifier(record.publisherId, "$.publisherId"),
        capabilities: fields.capabilities,
        ...(fields.description ? { description: fields.description } : {}),
        ...(fields.catalogue ? { catalogue: fields.catalogue } : {}),
        ...(fields.events === undefined ? {} : { events: fields.events }),
        ...(fields.fixtureAssets === undefined ? {} : { fixtureAssets: fields.fixtureAssets }),
        ...(fields.documentation === undefined ? {} : { documentation: fields.documentation }),
    };
    if (resourcePublisher(sourceId) !== api.publisherId) {
        throw new TypeError("Source namespace must match publisherId");
    }
    validateDeprecationReferences(api.capabilities, hasParent);
    validateResponseEffectAuthority(api, sourceId);
    validateSchemaResolvers(api, hasParent);
    if (canonicalIJsonBytes(api).byteLength > DEFAULT_RELEASE_LIMITS.maxDocumentBytes) {
        throw new TypeError("Source capability description exceeds its byte limit");
    }
    return api;
}
