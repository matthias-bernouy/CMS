import type { SourceScope } from "@bernouy/ulvia-sources/runtime";
import type { SourceReference } from "@bernouy/ulvia-sources";

export interface SourceReturnConnectionOwner extends SourceScope {
    readonly source: SourceReference;
    readonly runtimeInstanceId: string;
    readonly accountId: string;
}
/** Private encrypted state. Never return credentials through a capability/admin DTO. */
interface SourceReturnConnectionIdentity {
    readonly format: "ulvia-source-return/v1";
    readonly owner: SourceReturnConnectionOwner;
    readonly installationId: string;
    readonly gatewayOrigin: string;
    readonly generation: number;
}
export type SourceReturnConnection = Readonly<
    SourceReturnConnectionIdentity & ({ status: "active"; token: string } | { status: "revoked" })
>;
export type ActiveSourceReturnConnection = Extract<SourceReturnConnection, { status: "active" }>;
export interface SourceReturnConnectionConfiguration {
    readonly installationId: string;
    readonly gatewayOrigin: string;
    readonly generation: number;
    readonly token: string;
}
export interface SourceReturnConnectionStorage {
    get(key: string): Promise<string | null>;
    compareAndSet(key: string, expected: string | null, value: string): Promise<boolean>;
}
export interface SourceReturnConnectionOptions {
    readonly owner: SourceReturnConnectionOwner;
    readonly storage: SourceReturnConnectionStorage;
    readonly allowPrivateHttp?: boolean;
}
