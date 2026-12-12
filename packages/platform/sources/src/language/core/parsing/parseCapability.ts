import { parseDocumentationReferences } from "../../documentation/manifest";
import { ReleaseValidationError } from "../protocol/errors";
import { type ReleaseLimits } from "../protocol/limits";
import {
    expectArray,
    expectBoolean,
    expectRecord,
    expectString,
    optionalString,
    rejectUnknownKeys,
} from "../protocol/values";
import type {
    CapabilityAccess,
    CapabilityBehavior,
    CapabilityDefinition,
    CapabilityErrorDefinition,
    CapabilityExecution,
    CapabilityResponseEffect,
    ContractFixtureAssetDefinition,
} from "../../interfaces/ContractRelease";
import type { UlviaObjectSchema, UlviaSchema } from "../../interfaces/UlviaSchema";
import { type SchemaParseState } from "../language/schema/context";
import { parseSchemaAt } from "../language/schema/parseSchema";
import { parseErrorCode, parseIdentifier } from "./identifiers";
import { validateMcpSchemas } from "./bindings/schemas";
import { parseCapabilityBindings } from "ulvia-sources/language/core/parsing/bindings/index";
import { parseCapabilityDeprecation } from "./parseDeprecation";
import { parseMocks } from "./parseMocks";

const ACCESS_LEVELS = new Set<CapabilityAccess>(["admin", "authenticated", "public"]);
const EFFECTS = new Set(["command", "query"] as const);
const EXECUTIONS = new Set<CapabilityExecution>(["operation", "sync"]);
const IDEMPOTENCY = new Set(["keyed", "natural", "none"] as const);
const RESPONSE_EFFECTS = new Set<CapabilityResponseEffect>(["session"]);

export function parseCapability(
    value: unknown,
    path: string,
    limits: Readonly<ReleaseLimits>,
    schemaState: SchemaParseState,
    assets: ReadonlyMap<string, ContractFixtureAssetDefinition>,
    referencedAssets: Set<string>,
): CapabilityDefinition {
    const record = expectRecord(value, path, "invalid_contract");
    rejectUnknownKeys(
        record,
        [
            "docs",
            "id",
            "description",
            "access",
            "behavior",
            "deprecation",
            "input",
            "output",
            "errors",
            "bindings",
            "mocks",
            "responseEffects",
            "schemaResolver",
        ],
        path,
        "invalid_contract",
    );
    const input = parseSchemaAt(record.input, `${path}.input`, schemaState, 1);
    if (input.type !== "object") {
        throw new ReleaseValidationError(
            "invalid_contract",
            "capability input must be an object schema",
            `${path}.input`,
        );
    }
    if (input.nullable) {
        throw new ReleaseValidationError(
            "invalid_contract",
            "capability input root must be non-nullable",
            `${path}.input.nullable`,
        );
    }
    let schemaResolver: CapabilityDefinition["schemaResolver"];
    if (record.schemaResolver !== undefined) {
        const role = expectRecord(record.schemaResolver, `${path}.schemaResolver`, "invalid_contract");
        rejectUnknownKeys(role, ["selector"], `${path}.schemaResolver`, "invalid_contract");
        const selector = parseSchemaAt(role.selector, `${path}.schemaResolver.selector`, schemaState, 1);
        if (selector.type !== "object") {
            throw new ReleaseValidationError("invalid_contract", "resolver selector must be an object", path);
        }
        schemaResolver = { selector };
    }
    const description = optionalString(record.description, `${path}.description`, "invalid_contract", 4096);
    const output = parseSchemaAt(record.output, `${path}.output`, schemaState, 1);
    const errors = parseErrors(record.errors, `${path}.errors`, schemaState);
    const behavior = parseBehavior(record.behavior, `${path}.behavior`);
    if (
        hasResourceProfile(input) ||
        errors.some((error) => error.output && hasResourceProfile(error.output)) ||
        (hasResourceProfile(output) &&
            !(
                output.type === "binary" &&
                output.resource &&
                behavior.effect === "query" &&
                behavior.execution === "sync"
            ))
    ) {
        throw new ReleaseValidationError(
            "invalid_contract",
            "native resources require a synchronous binary query output",
            path,
        );
    }
    const bindings = parseCapabilityBindings(record, path, limits);
    if (bindings.bindings.some((binding) => binding.transport === "mcp")) {
        validateMcpSchemas(input as UlviaObjectSchema, output, errors, path);
    }
    const responseEffects = parseResponseEffects(record.responseEffects, `${path}.responseEffects`);
    return {
        id: parseIdentifier(record.id, `${path}.id`),
        ...(record.docs === undefined ? {} : { docs: parseDocumentationReferences(record.docs) }),
        ...(description ? { description } : {}),
        access: enumValue(record.access, `${path}.access`, ACCESS_LEVELS),
        behavior,
        ...(schemaResolver ? { schemaResolver } : {}),
        input: input as UlviaObjectSchema,
        output,
        errors,
        ...bindings,
        ...(responseEffects ? { responseEffects } : {}),
        ...(record.mocks === undefined
            ? {}
            : {
                  mocks: parseMocks(
                      record.mocks,
                      `${path}.mocks`,
                      input,
                      output,
                      errors,
                      assets,
                      referencedAssets,
                      limits,
                  ),
              }),
        ...(record.deprecation === undefined
            ? {}
            : { deprecation: parseCapabilityDeprecation(record.deprecation, `${path}.deprecation`) }),
    };
}

function parseResponseEffects(value: unknown, path: string): readonly CapabilityResponseEffect[] | undefined {
    if (value === undefined) {
        return undefined;
    }
    const source = expectArray(value, path, "invalid_contract");
    if (source.length === 0) {
        throw new ReleaseValidationError(
            "invalid_contract",
            "must declare at least one supported response effect",
            path,
        );
    }
    const effects = source.map((effect, index) => enumValue(effect, `${path}[${index}]`, RESPONSE_EFFECTS));
    if (new Set(effects).size !== effects.length) {
        throw new ReleaseValidationError("invalid_contract", "contains duplicate response effects", path);
    }
    return effects;
}

function parseBehavior(value: unknown, path: string): CapabilityBehavior {
    const record = expectRecord(value, path, "invalid_contract");
    rejectUnknownKeys(record, ["effect", "idempotency", "execution", "sensitive"], path, "invalid_contract");
    const sensitive = expectBoolean(record.sensitive, `${path}.sensitive`, "invalid_contract");
    const effect = enumValue(record.effect, `${path}.effect`, EFFECTS);
    const execution = enumValue(record.execution, `${path}.execution`, EXECUTIONS);
    if (effect === "query") {
        if (Object.hasOwn(record, "idempotency")) {
            throw new ReleaseValidationError(
                "invalid_contract",
                "queries must not declare idempotency",
                `${path}.idempotency`,
            );
        }
        return { effect, execution, sensitive };
    }
    return {
        effect,
        execution,
        sensitive,
        idempotency: enumValue(record.idempotency, `${path}.idempotency`, IDEMPOTENCY),
    };
}

function parseErrors(
    value: unknown,
    path: string,
    schemaState: SchemaParseState,
): readonly CapabilityErrorDefinition[] {
    const source = value === undefined ? [] : expectArray(value, path, "invalid_contract");
    if (source.length > 128) {
        throw new ReleaseValidationError("invalid_contract", "must not exceed 128 declared errors", path);
    }
    const errors = source.map((item, index) => {
        const itemPath = `${path}[${index}]`;
        const record = expectRecord(item, itemPath, "invalid_contract");
        rejectUnknownKeys(record, ["code", "description", "retryable", "output"], itemPath, "invalid_contract");
        const description = optionalString(record.description, `${itemPath}.description`, "invalid_contract", 4096);
        return {
            code: parseErrorCode(record.code, `${itemPath}.code`),
            ...(description ? { description } : {}),
            retryable: expectBoolean(record.retryable, `${itemPath}.retryable`, "invalid_contract"),
            ...(record.output === undefined
                ? {}
                : { output: parseSchemaAt(record.output, `${itemPath}.output`, schemaState, 1) }),
        };
    });
    if (new Set(errors.map((error) => error.code)).size !== errors.length) {
        throw new ReleaseValidationError("invalid_contract", "contains duplicate error codes", path);
    }
    return errors;
}

function enumValue<T extends string>(value: unknown, path: string, accepted: ReadonlySet<T>): T {
    const parsed = expectString(value, path, "invalid_contract", 32) as T;
    if (!accepted.has(parsed)) {
        throw new ReleaseValidationError("invalid_contract", `unsupported value ${JSON.stringify(parsed)}`, path);
    }
    return parsed;
}

function hasResourceProfile(schema: UlviaSchema): boolean {
    if (schema.type === "binary") {
        return schema.resource === true;
    }
    if (schema.type === "object") {
        return Object.values(schema.properties).some(hasResourceProfile);
    }
    if (schema.type === "array") {
        return hasResourceProfile(schema.items);
    }
    if (schema.type === "map") {
        return hasResourceProfile(schema.values);
    }
    return false;
}
