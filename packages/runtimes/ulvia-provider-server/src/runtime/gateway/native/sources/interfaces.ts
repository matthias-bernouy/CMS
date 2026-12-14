import type { Db } from "mongodb";
import type { SourceScope } from "@bernouy/ulvia-sources/runtime";
import type { SourceCredentialStore } from "@bernouy/cms-gateway/source/credentials";
import type { NodeSourceHttpNetworkOptions } from "@bernouy/cms-gateway/source/node";

/** Host-only composition; neither HTTP input nor Source code can supply these ports. */
export interface NativeSourceGatewayOptions {
    readonly db: Db;
    readonly scope: SourceScope;
    readonly credentials: Pick<SourceCredentialStore, "read" | "state" | "findByKeyId" | "activeStateByKeyId">;
    active(): Promise<boolean>;
    readonly network: Omit<NodeSourceHttpNetworkOptions, "authorize" | "nowSeconds">;
    readonly listener?: Readonly<{ origin: string; address: string }>;
    readonly clock?: () => string;
    readonly commandSettled?: (sourceId: string, capabilityId: string) => void;
}
