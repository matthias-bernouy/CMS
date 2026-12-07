import { RepositoryResponseTooLargeError } from "repository/repository-http/errors";
import { repositoryBaseUrl } from "repository/repository-http/baseUrl";

export function repositoryUrl(value: string, options: Readonly<{ allowInsecureHttp?: boolean }> = {}): URL {
    return repositoryBaseUrl(value, "Publication", options);
}

export async function boundedResponseBytes(
    response: Response,
    maximum: number,
    signal?: AbortSignal,
): Promise<Uint8Array> {
    const declared = Number(response.headers.get("content-length"));
    if ((Number.isFinite(declared) && declared > maximum) || !Number.isSafeInteger(maximum) || maximum < 0) {
        await response.body?.cancel();
        throw new RepositoryResponseTooLargeError("Repository response exceeds its declared byte limit");
    }
    if (!response.body) {
        throw new Error("Repository response has no body");
    }
    const reader = response.body.getReader();
    const abort = () => {
        void reader.cancel(signal?.reason).catch(() => undefined);
    };
    signal?.addEventListener("abort", abort, { once: true });
    const chunks: Uint8Array[] = [];
    let length = 0;
    try {
        for (;;) {
            signal?.throwIfAborted();
            const part = await reader.read();
            signal?.throwIfAborted();
            if (part.done) {
                break;
            }
            length += part.value.byteLength;
            if (length > maximum) {
                await reader.cancel();
                throw new RepositoryResponseTooLargeError("Repository response exceeds its declared byte limit");
            }
            chunks.push(part.value);
        }
    } finally {
        signal?.removeEventListener("abort", abort);
        await reader.cancel().catch(() => undefined);
        reader.releaseLock();
    }
    const bytes = new Uint8Array(length);
    let offset = 0;
    for (const chunk of chunks) {
        bytes.set(chunk, offset);
        offset += chunk.byteLength;
    }
    return bytes;
}
