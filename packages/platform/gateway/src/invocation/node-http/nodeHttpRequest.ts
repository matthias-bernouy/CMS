import { toResponse } from "./nodeHttpResponse";
import { pinnedHttpAgent, pinnedHttpsAgent } from "./pinnedAgents";
import { request as httpRequest, type RequestOptions } from "node:http";
import { request as httpsRequest } from "node:https";
import type { ResolvedAddress } from "cms-gateway/invocation/node-http/addressPolicy";
import { pipeHttpBody } from "./pipeBody";

export interface PinnedHttpRequest {
    readonly url: URL;
    readonly address: ResolvedAddress;
    readonly method: string;
    readonly headers: Readonly<Record<string, string>>;
    readonly body?: string | ReadableStream<Uint8Array>;
    readonly maxBodyBytes?: number;
    readonly signal: AbortSignal;
}

/** Node dials the selected IP while retaining the approved URL for Host and TLS SNI. */
export async function sendPinnedHttpRequest(value: PinnedHttpRequest): Promise<Response> {
    return new Promise<Response>((resolve, reject) => {
        const responseReceived = new AbortController();
        let upload: Promise<void> = Promise.resolve();
        const secure = value.url.protocol === "https:";
        const headers: Record<string, string> = { ...value.headers, host: value.url.host };
        let expectedLength: number | undefined;
        if (typeof value.body === "string") {
            headers["content-length"] = String(Buffer.byteLength(value.body));
        } else if (value.body instanceof ReadableStream && headers["content-length"] === undefined) {
            headers["transfer-encoding"] = "chunked";
        } else if (value.body instanceof ReadableStream) {
            const declared = headers["content-length"]!;
            expectedLength = Number(declared);
            if (
                !/^\d+$/u.test(declared) ||
                !Number.isSafeInteger(expectedLength) ||
                expectedLength < 0 ||
                expectedLength > (value.maxBodyBytes ?? Number.MAX_SAFE_INTEGER)
            ) {
                throw new TypeError("Invalid declared HTTP request content length");
            }
        }
        const options: RequestOptions = {
            protocol: value.url.protocol,
            hostname: value.address.address,
            family: value.address.family,
            ...(value.url.port ? { port: value.url.port } : {}),
            path: `${value.url.pathname}${value.url.search}`,
            method: value.method,
            headers,
            signal: value.signal,
            agent: secure ? pinnedHttpsAgent : pinnedHttpAgent,
            ...(secure ? { servername: value.url.hostname.replace(/^\[|\]$/g, "") } : {}),
        };
        const request = (secure ? httpsRequest : httpRequest)(options, (incoming) => {
            responseReceived.abort(new Error("HTTP peer responded before the upload finished"));
            void upload.then(
                () => {
                    try {
                        resolve(toResponse(incoming, value.method));
                    } catch (error) {
                        incoming.destroy();
                        reject(error);
                    }
                },
                (error) => {
                    incoming.destroy();
                    reject(error);
                },
            );
        });
        request.once("error", reject);
        if (value.body instanceof ReadableStream) {
            upload = pipeHttpBody(
                value.body,
                request,
                value.signal,
                value.maxBodyBytes,
                responseReceived.signal,
                expectedLength,
            );
            void upload.catch(reject);
        } else {
            request.end(value.body);
        }
    });
}

export { toResponse } from "./nodeHttpResponse";
