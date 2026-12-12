import type { SourceRuntimeOptions } from "../interfaces";

/** Capture authority callbacks and adapter methods before asynchronous ancestry preparation. */
export function receiverOptions(value: SourceRuntimeOptions): SourceRuntimeOptions {
    if (
        !value ||
        typeof value.authenticate !== "function" ||
        typeof value.authorize !== "function" ||
        typeof value.installations?.get !== "function" ||
        typeof value.installations.authorityState !== "function" ||
        (value.nowSeconds !== undefined && typeof value.nowSeconds !== "function")
    ) {
        throw new TypeError(
            "Source runtime requires native authentication, authorization and current installation reads",
        );
    }
    const operations = value.operations;
    if (operations && (typeof operations.register !== "function" || typeof operations.enqueue !== "function")) {
        throw new TypeError("Invalid Source durable operation adapter");
    }
    if (operations && typeof value.authorizeRecoveredOperation !== "function") {
        throw new TypeError("Source durable operations require recovered-worker authorization");
    }
    const versions = value.schemaVersions;
    if (versions && typeof versions.seal !== "function") {
        throw new TypeError("Invalid Source schema version store");
    }
    return Object.freeze({
        ...value,
        scope: Object.freeze({ ...value.scope }),
        installations: Object.freeze({
            get: value.installations.get.bind(value.installations),
            authorityState: value.installations.authorityState.bind(value.installations),
        }),
        ...(operations
            ? {
                  operations: Object.freeze({
                      register: operations.register.bind(operations),
                      enqueue: operations.enqueue.bind(operations),
                  }),
              }
            : {}),
        ...(versions ? { schemaVersions: Object.freeze({ seal: versions.seal.bind(versions) }) } : {}),
    });
}
