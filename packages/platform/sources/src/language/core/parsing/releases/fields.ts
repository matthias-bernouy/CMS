import { parseContractEvents } from "../../events/parse";
import { parseDocumentation } from "../../../documentation/manifest";
import { ReleaseValidationError } from "../../protocol/errors";
import type { ReleaseLimits } from "../../protocol/limits";
import { expectArray, expectRecord, optionalString, expectString, rejectUnknownKeys } from "../../protocol/values";
import { createSchemaState } from "../../language/schema/context";
import type { CapabilityApi } from "../../../interfaces/ContractRelease";
import { parseFixtureAssets } from "../parseFixtureAssets";
import { parseCapability } from "../parseCapability";

export function parseCapabilityFields(
    record: Record<string, unknown>,
    limits: Readonly<ReleaseLimits>,
    hasParent: boolean,
    allowInheritedOnly = false,
): Pick<CapabilityApi, "capabilities" | "events" | "fixtureAssets" | "documentation" | "description" | "catalogue"> {
    const source = expectArray(record.capabilities, "$.capabilities", "invalid_contract");
    if (source.length > limits.maxCapabilities) {
        throw new ReleaseValidationError(
            "invalid_contract",
            `capabilities must contain between 1 and ${limits.maxCapabilities} entries`,
            "$.capabilities",
        );
    }
    const documentation = parseDocumentation(record.documentation);
    const schemaState = createSchemaState(limits);
    const fixtureAssets = parseFixtureAssets(record.fixtureAssets, limits);
    const assetsById = new Map(fixtureAssets?.map((asset) => [asset.id, asset]));
    const referencedAssets = new Set<string>();
    const capabilities = source.map((capability, index) =>
        parseCapability(capability, `$.capabilities[${index}]`, limits, schemaState, assetsById, referencedAssets),
    );
    const events = parseContractEvents(record.events, schemaState, hasParent);
    if (source.length === 0 && !events?.length && !(hasParent && allowInheritedOnly)) {
        throw new ReleaseValidationError("invalid_contract", "a contract must declare capabilities or events", "$");
    }
    const docPaths = new Set(documentation?.map((doc) => doc.path));
    for (const capability of [...capabilities, ...(events ?? [])]) {
        for (const path of capability.docs ?? []) {
            if (!docPaths.has(path)) {
                throw new ReleaseValidationError("invalid_contract", `missing capability documentation: ${path}`);
            }
        }
    }
    for (const asset of fixtureAssets ?? []) {
        if (!referencedAssets.has(asset.id)) {
            throw new ReleaseValidationError("invalid_contract", `unused fixture asset ${asset.id}`, "$.fixtureAssets");
        }
    }
    if (new Set(capabilities.map((capability) => capability.id)).size !== capabilities.length) {
        throw new ReleaseValidationError("invalid_contract", "contains duplicate capability IDs", "$.capabilities");
    }
    const description = optionalString(record.description, "$.description", "invalid_contract", 4096);
    const catalogue = parseCatalogueMetadata(record.catalogue);
    return { capabilities, events, fixtureAssets, documentation, description, catalogue };
}

export function validateResponseEffectAuthority(release: Pick<CapabilityApi, "capabilities">, sourceId: string): void {
    for (const [index, capability] of release.capabilities.entries()) {
        if (!capability.responseEffects?.includes("session")) {
            continue;
        }
        const path = `$.capabilities[${index}].responseEffects`;
        if (sourceId !== "ulvia/cms.access") {
            throw new ReleaseValidationError(
                "invalid_contract",
                "session response effects are reserved to ulvia/cms.access",
                path,
            );
        }
        if (
            capability.access !== "public" ||
            capability.behavior.effect !== "command" ||
            capability.behavior.execution !== "sync" ||
            capability.output.type === "binary"
        ) {
            throw new ReleaseValidationError(
                "invalid_contract",
                "session response effects require a public synchronous structured command",
                path,
            );
        }
    }
}

function parseCatalogueMetadata(value: unknown): CapabilityApi["catalogue"] {
    if (value === undefined) {
        return undefined;
    }
    const record = expectRecord(value, "$.catalogue", "invalid_contract");
    rejectUnknownKeys(record, ["icon", "categories"], "$.catalogue", "invalid_contract");
    const icon = optionalCatalogueToken(record.icon, "$.catalogue.icon");
    const categories =
        record.categories === undefined
            ? undefined
            : expectArray(record.categories, "$.catalogue.categories", "invalid_contract").map((category, index) =>
                  catalogueToken(category, `$.catalogue.categories[${index}]`),
              );
    if (categories && (categories.length === 0 || categories.length > 6)) {
        throw new ReleaseValidationError(
            "invalid_contract",
            "must contain between 1 and 6 categories",
            "$.catalogue.categories",
        );
    }
    if (categories && new Set(categories).size !== categories.length) {
        throw new ReleaseValidationError("invalid_contract", "contains duplicate categories", "$.catalogue.categories");
    }
    if (!icon && !categories) {
        throw new ReleaseValidationError("invalid_contract", "must include icon or categories", "$.catalogue");
    }
    return { ...(icon ? { icon } : {}), ...(categories ? { categories: categories.sort() } : {}) };
}

function optionalCatalogueToken(value: unknown, path: string): string | undefined {
    return value === undefined ? undefined : catalogueToken(value, path);
}

function catalogueToken(value: unknown, path: string): string {
    const token = expectString(value, path, "invalid_contract", 32);
    if (!/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/u.test(token)) {
        throw new ReleaseValidationError("invalid_contract", "must be a lowercase hyphenated token", path);
    }
    return token;
}
