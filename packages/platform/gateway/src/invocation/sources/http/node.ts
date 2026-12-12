import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import type { SourceHttpExchange, SourceHttpNetwork } from "./interfaces";
import { selectGatewayAddress, isLoopbackLiteral } from "cms-gateway/invocation/node-http/addressPolicy";
import type { ResolvedAddress } from "cms-gateway/invocation/node-http/addressPolicy";
import { sendPinnedHttpRequest } from "cms-gateway/invocation/node-http/nodeHttpRequest";
import type { PinnedHttpRequest } from "cms-gateway/invocation/node-http/nodeHttpRequest";
import { withAbort } from "cms-gateway/invocation/http/transport/withAbort";
import { inspectSourceInvocationClaims } from "cms-gateway/protocol/source/token";
import { sourceInvocationIsCurrent } from "cms-gateway/protocol/source/claims";
import { canonicalizeIJson } from "@bernouy/ulvia-sources/language/protocol";
import { captureSourceExchange, sourceHeaders } from "./headers";
import { SourceGatewayError } from "../errors";

export interface NodeSourceHttpNetworkOptions {
    /** Host rechecks current actor/Source/tenant authority after DNS, then returns one native signed lease. */
    readonly authorize: (request: SourceHttpExchange) => Promise<Readonly<{ token: string }>>;
    readonly allowPrivateAddresses?: boolean;
    readonly resolveAddresses?: (hostname: string) => Promise<readonly ResolvedAddress[]>;
    readonly sendPinned?: (request: PinnedHttpRequest) => Promise<Response>;
    readonly nowSeconds?: () => number;
}

/** Native Source network boundary: approved origin/SNI stay stable while Node dials one checked address. */
export class NodeSourceHttpNetwork implements SourceHttpNetwork {
    private readonly options: NodeSourceHttpNetworkOptions;
    constructor(value: NodeSourceHttpNetworkOptions) {
        if (
            !value ||
            typeof value.authorize !== "function" ||
            "resolveToken" in value ||
            (value.nowSeconds !== undefined && typeof value.nowSeconds !== "function") ||
            (value.resolveAddresses !== undefined && typeof value.resolveAddresses !== "function") ||
            (value.sendPinned !== undefined && typeof value.sendPinned !== "function") ||
            (value.allowPrivateAddresses !== undefined && typeof value.allowPrivateAddresses !== "boolean")
        ) {
            throw new TypeError("Native Source network requires an explicit current-authority broker");
        }
        this.options = Object.freeze({ ...value });
    }
    async exchange(value: SourceHttpExchange): Promise<Response> {
        const request = captureSourceExchange(value);
        const origin = new URL(request.origin);
        if (
            origin.origin !== request.origin ||
            (origin.protocol !== "https:" &&
                !(
                    origin.protocol === "http:" &&
                    (isLoopbackLiteral(origin.hostname) || this.options.allowPrivateAddresses)
                ))
        ) {
            throw new SourceGatewayError(
                "invalid_input",
                "Source origin is not an approved canonical transport origin",
            );
        }
        const url = new URL(request.pathAndQuery, origin);
        if (!request.pathAndQuery.startsWith("/") || url.origin !== origin.origin || url.hash) {
            throw new SourceGatewayError("invalid_input", "Source binding escaped its approved origin");
        }
        const hostname = origin.hostname.replace(/^\[|\]$/gu, "");
        const addresses = await withAbort(
            () => (this.options.resolveAddresses ?? resolveAddresses)(hostname),
            request.signal,
        );
        if (!Array.isArray(addresses) || addresses.length > 64) {
            throw new SourceGatewayError("invalid_input", "Source DNS result exceeds its address bound");
        }
        const selected = selectGatewayAddress(origin, addresses, this.options.allowPrivateAddresses);
        const address = Object.freeze({ address: selected.address, family: selected.family });
        request.signal.throwIfAborted();
        const authorization = await withAbort(() => this.options.authorize(request), request.signal);
        const token = authorization?.token;
        const claims = inspectSourceInvocationClaims(token);
        const { issuedAt, expiresAt, ...scope } = claims;
        const { issuedAt: preparedAt, expiresAt: deadline, ...expected } = request.claims;
        const now = (this.options.nowSeconds ?? (() => Math.floor(Date.now() / 1000)))();
        if (
            canonicalizeIJson(scope) !== canonicalizeIJson(expected) ||
            issuedAt < preparedAt - 5 ||
            expiresAt > deadline ||
            !sourceInvocationIsCurrent(claims, now)
        ) {
            throw new SourceGatewayError(
                "not_authorized",
                "Source broker lease does not match the prepared invocation",
            );
        }
        const headers = sourceHeaders(request, token);
        if (request.authorizeDispatch) {
            await withAbort(() => request.authorizeDispatch!(), request.signal);
        }
        if (!sourceInvocationIsCurrent(claims, (this.options.nowSeconds ?? (() => Math.floor(Date.now() / 1000)))())) {
            throw new SourceGatewayError("not_authorized", "Source broker lease expired during final authorization");
        }
        request.signal.throwIfAborted();
        request.onDispatch?.();
        return (this.options.sendPinned ?? sendPinnedHttpRequest)({
            url,
            address,
            method: request.method,
            headers,
            maxBodyBytes: request.bodyLimit,
            ...(request.body === undefined ? {} : { body: request.body }),
            signal: request.signal,
        });
    }
}
async function resolveAddresses(hostname: string): Promise<readonly ResolvedAddress[]> {
    const family = isIP(hostname);
    if (family === 4 || family === 6) {
        return [{ address: hostname, family }];
    }
    return (await lookup(hostname, { all: true, verbatim: true })).filter(
        (address): address is ResolvedAddress => address.family === 4 || address.family === 6,
    );
}
