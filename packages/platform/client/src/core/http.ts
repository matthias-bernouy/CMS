import { parseStrictJson } from "@bernouy/ulvia-sources/language/protocol";
import type { ClientOptions } from "../interfaces/client";

export class UlviaClientError extends Error {
    constructor(
        readonly code: string,
        readonly status: number,
        readonly requestId?: string,
        readonly retryable = false,
        readonly output?: unknown,
    ) {
        super(`Ulvia request failed: ${code} (${status})`);
    }
}

export function clientOrigin(value: string): string {
    const url = new URL(value);
    const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) || url.hostname.endsWith(".localhost");
    if (
        url.username ||
        url.password ||
        url.search ||
        url.hash ||
        url.pathname !== "/" ||
        (url.protocol !== "https:" && !(url.protocol === "http:" && loopback))
    ) {
        throw new TypeError("Client URL must be an HTTPS origin or a loopback HTTP origin");
    }
    return url.origin;
}

export class ClientHttp {
    readonly origin: string;
    readonly maximum: number;
    constructor(private readonly options: ClientOptions) {
        this.origin = clientOrigin(options.origin);
        this.maximum = options.maxResponseBytes ?? 2 * 1024 * 1024;
        if (
            !Number.isSafeInteger(this.maximum) ||
            this.maximum < 1 ||
            this.maximum > 16 * 1024 * 1024 ||
            !Number.isSafeInteger(options.timeoutMs ?? 30000) ||
            (options.timeoutMs ?? 30000) < 1
        ) {
            throw new TypeError("Invalid client resource limits");
        }
    }
    async credentialKey(): Promise<string> {
        const token = await this.options.token();
        if (!/^pat_[A-Za-z0-9_-]{43}$/u.test(token)) {
            throw new TypeError("A valid personal access token is required");
        }
        const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
        return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
    }
    async request(path: string, init: RequestInit = {}): Promise<Response> {
        const url = new URL(path, this.origin);
        if (!path.startsWith("/") || path.startsWith("//") || url.origin !== this.origin) {
            throw new TypeError("Client requests must remain on the configured origin");
        }
        const token = await this.options.token();
        if (!/^pat_[A-Za-z0-9_-]{43}$/u.test(token)) {
            throw new TypeError("A valid personal access token is required");
        }
        const headers = new Headers(init.headers);
        headers.set("authorization", `Bearer ${token}`);
        headers.set("accept", "application/json, image/png, application/octet-stream");
        const signal = AbortSignal.any([
            AbortSignal.timeout(this.options.timeoutMs ?? 30000),
            ...(init.signal ? [init.signal] : []),
        ]);
        const response = await (this.options.fetch ?? globalThis.fetch)(url, {
            ...init,
            headers,
            signal,
            redirect: "error",
            credentials: "omit",
        });
        if (response.status >= 300 && response.status < 400) {
            await response.body?.cancel();
            throw new UlviaClientError("redirect_refused", response.status);
        }
        return response;
    }
    async json<T>(response: Response): Promise<T> {
        const requestId = response.headers.get("x-ulvia-request-id") ?? undefined;
        const reader = response.body?.getReader();
        let size = 0;
        const chunks: Uint8Array[] = [];
        try {
            if (reader) {
                for (;;) {
                    const part = await reader.read();
                    if (part.done) {
                        break;
                    }
                    size += part.value.byteLength;
                    if (size > this.maximum) {
                        await reader.cancel();
                        throw new UlviaClientError("response_too_large", response.status, requestId);
                    }
                    chunks.push(part.value);
                }
            }
        } finally {
            reader?.releaseLock();
        }
        const bytes = new Uint8Array(size);
        let offset = 0;
        for (const chunk of chunks) {
            bytes.set(chunk, offset);
            offset += chunk.byteLength;
        }
        let value: Record<string, any> | null;
        try {
            value = size ? (parseStrictJson(bytes, this.maximum, 64) as Record<string, any>) : null;
        } catch {
            throw new UlviaClientError(
                response.ok ? "invalid_json_response" : "http_error",
                response.status,
                requestId,
            );
        }
        if (!response.ok) {
            const error = value?.error ?? value?.failure;
            throw new UlviaClientError(
                String(error?.code ?? "http_error"),
                response.status,
                requestId,
                error?.retryable === true,
                error?.output,
            );
        }
        return value as T;
    }
}
