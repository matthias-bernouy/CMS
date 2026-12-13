import type { SourceRuntimeOptions, SourceRuntime } from "@bernouy/ulvia-sdk/runtime";
import type { SourceReference } from "@bernouy/ulvia-sources";
import type { SourceScope } from "@bernouy/ulvia-sources/runtime";
import type { UlviaProviderFeatureServices } from "@bernouy/ulvia-provider/sources";
import type { createNativeSourceGateway } from "../index";
import type { SourceCredentialStore } from "@bernouy/cms-gateway/source/credentials";

export interface NativeInstanceSourceHostOptions {
    readonly gateway: Awaited<ReturnType<typeof createNativeSourceGateway>>;
    readonly credentials: Pick<SourceCredentialStore, "read">;
    readonly scope: SourceScope;
    readonly endpoint: string;
    readonly accountId: string;
    readonly authorityId: string;
    readonly label: string;
    readonly build: { readonly version: string; readonly digest: string };
    readonly services: UlviaProviderFeatureServices;
    readonly execution: Pick<SourceRuntimeOptions, "executeKeyed" | "operations" | "schemaVersions" | "logger">;
    /** Code-owned mounting; neither catalogue JSON nor a remote runtime supplies this factory. */
    mount(
        pin: SourceReference,
        services: UlviaProviderFeatureServices,
        options: SourceRuntimeOptions,
    ): Promise<SourceRuntime>;
    readonly clock: () => string;
    readonly retain: () => () => void;
    reportFailure(error: unknown): void;
}
