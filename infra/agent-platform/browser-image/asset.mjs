const maximum = 4194304;
const types = new Set(["image/png", "image/jpeg", "image/webp", "image/gif"]);
export class AssetReadRefusal extends Error {
    constructor(code, message) {
        super(message);
        this.code = code;
    }
}
/** Runs inside the Browser VM; the host proxy checks every destination independently.
 * @param {null | ((bytes: Uint8Array, contentType: string, signal: AbortSignal) => Promise<{bytes: Uint8Array, contentType: string}>)} [normalize]
 */
export async function asset(url, request = fetch, normalize = null) {
    const signal = AbortSignal.timeout(15000),
        sourceLimit = normalize ? 16777216 : maximum;
    for (let redirects = 0; redirects <= 3; redirects++) {
        const target = new URL(url);
        if (
            target.protocol !== "https:" ||
            target.username ||
            target.password ||
            target.hash ||
            target.href.length > 4096
        ) {
            throw new AssetReadRefusal("URL", "A public HTTPS asset URL is required");
        }
        const response = await request(target.href, {
            proxy: "http://127.0.0.1:3128",
            redirect: "manual",
            credentials: "omit",
            headers: { accept: "image/png,image/jpeg,image/webp,image/gif" },
            signal,
        });
        if ([301, 302, 303, 307, 308].includes(response.status)) {
            const next = response.headers.get("location");
            await response.body?.cancel();
            if (!next || redirects === 3) {
                throw new AssetReadRefusal("REDIRECT_LIMIT", "Asset redirect limit exceeded");
            }
            url = new URL(next, target).href;
            continue;
        }
        const contentType = response.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
        let reason;
        if (!response.ok || !response.body) {
            reason = "HTTP_STATUS";
        } else if (!types.has(contentType)) {
            reason = "MEDIA_TYPE";
        } else if (Number(response.headers.get("content-length")) > sourceLimit) {
            reason = "SIZE";
        }
        if (reason) {
            await response.body?.cancel();
            throw new AssetReadRefusal(reason, "Asset status, type or size refused");
        }
        const reader = response.body.getReader(),
            chunks = [];
        let size = 0;
        try {
            for (;;) {
                signal.throwIfAborted();
                const { done, value } = await reader.read();
                if (done) {
                    break;
                }
                size += value.byteLength;
                if (size > sourceLimit) {
                    throw new AssetReadRefusal("SIZE", "Asset byte limit exceeded");
                }
                chunks.push(value);
            }
        } finally {
            await reader.cancel().catch(() => {});
            reader.releaseLock();
        }
        signal.throwIfAborted();
        const original = Buffer.concat(chunks);
        const result = normalize ? await normalize(original, contentType, signal) : { bytes: original, contentType };
        signal.throwIfAborted();
        if (result.bytes.byteLength > maximum) {
            throw new AssetReadRefusal("SIZE", "Normalized asset byte limit exceeded");
        }
        return { base64: Buffer.from(result.bytes).toString("base64"), contentType: result.contentType };
    }
    throw new AssetReadRefusal("REDIRECT_LIMIT", "Asset redirect limit exceeded");
}
