import type { IncomingMessage, ServerResponse } from "node:http";

export function protectResponse(response: ServerResponse): void {
    response.setHeader("Content-Type", "text/html; charset=utf-8");
    response.setHeader("Cache-Control", "no-store");
    response.setHeader("Referrer-Policy", "same-origin");
    response.setHeader("X-Content-Type-Options", "nosniff");
    response.setHeader("X-Frame-Options", "DENY");
    response.setHeader("Connection", "close");
    response.setHeader(
        "Content-Security-Policy",
        "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
    );
}

export async function readForm(request: IncomingMessage): Promise<URLSearchParams> {
    if (!/^application\/x-www-form-urlencoded(?:;\s*charset=utf-8)?$/iu.test(request.headers["content-type"] ?? "")) {
        throw new Error("Unsupported form");
    }
    const length = request.headers["content-length"];
    if (length !== undefined && (!/^\d+$/u.test(length) || Number(length) > 65536)) {
        throw new Error("Form is too large");
    }
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of request) {
        size += chunk.length;
        if (size > 65536) {
            throw new Error("Form is too large");
        }
        chunks.push(Buffer.from(chunk));
    }
    return new URLSearchParams(Buffer.concat(chunks).toString("utf8"));
}
