import type { SourceRuntimeOptions } from "@bernouy/ulvia-sdk/runtime";

/** Preserve host-selected authority and adapter methods while the shipped inventory is verified asynchronously. */
export function captureOfficialSourceOptions(value: SourceRuntimeOptions): SourceRuntimeOptions {
    const installations = value.installations;
    const operations = value.operations;
    const versions = value.schemaVersions;
    return Object.freeze({
        ...value,
        scope: Object.freeze({ ...value.scope }),
        installations: Object.freeze({
            get: installations.get.bind(installations),
            authorityState: installations.authorityState.bind(installations),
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
