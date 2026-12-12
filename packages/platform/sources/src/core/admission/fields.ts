import type { SourceRequirement, SourceReference } from "ulvia-sources/interfaces/SourceRelease";
import { parseResourceIdentifier, parseSemVer } from "ulvia-sources/language/core/parsing/identifiers";

function record(value: unknown, name: string, optional = false): Record<string, unknown> | undefined {
    if (optional && value === undefined) {
        return undefined;
    }
    if (!value || typeof value !== "object" || Array.isArray(value)) {
        throw new TypeError(`Invalid source ${name}`);
    }
    return value as Record<string, unknown>;
}

export function exactReference(value: unknown): SourceReference {
    const input = record(value, "parent")!;
    if (
        Object.keys(input).some((key) => !["sourceId", "version", "digest"].includes(key)) ||
        typeof input.sourceId !== "string" ||
        typeof input.version !== "string" ||
        typeof input.digest !== "string" ||
        !/^sha256:[a-f0-9]{64}$/u.test(input.digest)
    ) {
        throw new TypeError("Invalid exact source reference");
    }
    return {
        sourceId: parseResourceIdentifier(input.sourceId, "$.extends.sourceId"),
        version: parseSemVer(input.version, "$.extends.version"),
        digest: input.digest as SourceReference["digest"],
    };
}

export function requirement(value: unknown): SourceRequirement {
    const input = record(value, "requirement")!;
    if (Object.keys(input).some((key) => !["sourceId", "capabilityId", "versionRange", "optional"].includes(key))) {
        throw new TypeError("Invalid source requirement fields");
    }
    return input as unknown as SourceRequirement;
}

export function connectionRecord(value: unknown): Record<string, unknown> | undefined {
    const input = record(value, "connection", true);
    const keys = [
        "buildVersionRange",
        "configuration",
        "credentialSlots",
        "endpoint",
        "links",
        "dataPolicy",
        "recovery",
    ];
    if (input && Object.keys(input).some((key) => !keys.includes(key))) {
        throw new TypeError("Invalid source connection fields");
    }
    return input;
}
