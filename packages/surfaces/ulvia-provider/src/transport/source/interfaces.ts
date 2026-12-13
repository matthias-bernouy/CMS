import type { SourceRuntime } from "@bernouy/ulvia-sdk/runtime";
import type { SourceReference } from "@bernouy/ulvia-sources";
import type { SourceReceiverScope } from "@bernouy/cms-gateway/source/protocol";
import type { SourceRuntimeReport } from "@bernouy/ulvia-sources/runtime";
import type { Logger } from "@bernouy/logging";

declare const sourceHostResource: unique symbol;
export interface SourceHostResource {
    readonly source: SourceReference;
    readonly scope: SourceReceiverScope;
    readonly fetch: SourceRuntime["fetch"];
    readonly [sourceHostResource]: true;
}
export interface SourceHostResourceOptions {
    readonly runtime: SourceRuntime;
    readonly scope: SourceReceiverScope;
    readReport(): Promise<SourceRuntimeReport>;
}
export interface SourceHostLease {
    readonly resource: SourceHostResource;
    release(): void;
}
export interface SourceHostOptions {
    /** Authenticate a native invocation before opening its exact scoped runtime. The SDK independently verifies it. */
    authenticateInvocation(request: Request): Promise<SourceHostLease | null>;
    /** Dedicated trusted authentication for a runtime/account/Source report, never a request-selected tenant. */
    authenticateReport(request: Request): Promise<SourceHostLease | null>;
    readonly logger?: Logger;
}
