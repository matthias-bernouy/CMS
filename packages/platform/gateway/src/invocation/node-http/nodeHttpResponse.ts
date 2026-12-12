import type { IncomingMessage } from "node:http";
import { RESOURCE_HEADER } from "cms-gateway/invocation/resource/metadata";
import { SESSION_EFFECT_HEADER } from "cms-gateway/protocol/TrustedCapabilityEffects";

export function toResponse(incoming: IncomingMessage, method: string): Response {
    const status = incoming.statusCode;
    if (!status || status < 200 || status > 599) {
        throw new TypeError("provider returned an invalid HTTP status");
    }
    const headers = new Headers();
    for (const name of [
        "content-type",
        "content-encoding",
        "x-ulvia-error-code",
        "x-ulvia-request-id",
        SESSION_EFFECT_HEADER,
        RESOURCE_HEADER,
        "retry-after",
        "etag",
        "content-disposition",
        "content-range",
        "accept-ranges",
        "cache-control",
        "content-length",
        "last-modified",
        "content-language",
        "expires",
        "vary",
        "location",
        "link",
    ]) {
        const value = incoming.headers[name];
        if (typeof value === "string") {
            headers.set(name, value);
        }
    }
    const bodyless = method === "HEAD" || status === 204 || status === 205 || status === 304;
    if (bodyless) {
        incoming.resume();
        return new Response(null, { status, headers });
    }
    let finished = false;
    let output: ReadableStreamDefaultController<Uint8Array>;
    const stopReading = () => {
        incoming.removeListener("data", data);
        incoming.removeListener("end", ended);
        incoming.removeListener("aborted", aborted);
    };
    const data = (chunk: Buffer) => {
        if (!finished) {
            output.enqueue(new Uint8Array(chunk));
            if (output.desiredSize !== null && output.desiredSize <= 0) {
                incoming.pause();
            }
        }
    };
    const complete = (error?: Error) => {
        if (!finished) {
            finished = true;
            stopReading();
            if (error) {
                output.error(error);
            } else {
                output.close();
            }
        }
    };
    const ended = () => complete();
    const failed = (error: Error) => complete(error);
    const aborted = () => complete(new Error("HTTP response ended before its body completed"));
    const closed = () => {
        if (!finished) {
            aborted();
        }
        incoming.removeListener("error", failed);
        incoming.removeListener("close", closed);
    };
    const body = new ReadableStream<Uint8Array>({
        start(controller) {
            output = controller;
            incoming.on("data", data);
            incoming.once("end", ended);
            incoming.once("error", failed);
            incoming.once("aborted", aborted);
            incoming.once("close", closed);
        },
        pull() {
            if (!finished) {
                incoming.resume();
            }
        },
        cancel() {
            finished = true;
            stopReading();
            incoming.destroy();
        },
    });
    return new Response(body, { status, headers });
}
