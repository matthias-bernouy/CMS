import type { BunFile } from "bun";
import { ReleaseValidationError } from "@bernouy/ulvia-sources/language";

/** Validation of caller-owned sources, distinct from compiler or filesystem failures. */
export class CollectionSourceValidationError extends Error {
    constructor(
        message: string,
        readonly path?: string,
        options?: ErrorOptions,
        readonly rule = "collection.source.invalid",
    ) {
        super(message, options);
        this.name = "CollectionSourceValidationError";
    }
}

export async function readSourceJson(file: BunFile, path: string): Promise<unknown> {
    try {
        return await file.json();
    } catch (cause) {
        if (!(cause instanceof SyntaxError)) {
            throw cause;
        }
        throw new CollectionSourceValidationError(
            `Invalid JSON in ${path}. Correct this source file and prepare again.`,
            path,
            { cause },
            "collection.source.invalid_json",
        );
    }
}

/** Add source context only around pure authored validation, never around filesystem IO. */
export function validateSource<T>(path: string, validate: () => T): T {
    try {
        return validate();
    } catch (cause) {
        if (!(cause instanceof Error) || (cause.constructor !== Error && !(cause instanceof ReleaseValidationError))) {
            throw cause;
        }
        throw new CollectionSourceValidationError(
            `${path}: ${cause.message}`,
            path,
            { cause },
            cause instanceof ReleaseValidationError ? `collection.source.${cause.code}` : "collection.source.invalid",
        );
    }
}
