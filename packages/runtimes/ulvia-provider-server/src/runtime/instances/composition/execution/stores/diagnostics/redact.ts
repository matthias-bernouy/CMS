const secretKey =
    /^(?:authorization|proxy-authorization|cookie|set-cookie|password|passwd|secret|clientSecret|sessionSecret|invocationSecret|kekHex|kek|accessToken|refreshToken|token|gatewayToken|privateKey|apiKey|credential)$/iu;
/** Structured capability bodies may contain credentials; known credential-shaped text is scrubbed too. */
export function redactEvidence(value: unknown): { value: unknown; redacted: boolean } {
    let redacted = false;
    const visit = (item: unknown, depth: number): unknown => {
        if (depth > 48) {
            redacted = true;
            return "[depth limit]";
        }
        if (typeof item === "string") {
            try {
                const decoded: unknown = JSON.parse(item);
                if (decoded && typeof decoded === "object") {
                    return JSON.stringify(visit(decoded, depth + 1));
                }
            } catch {}
            const cleaned = item
                .replace(/\bBearer\s+[A-Za-z0-9._~+\/-]+=*/giu, "Bearer [REDACTED]")
                .replace(
                    /((?:password|api[_-]?key|access[_-]?token|client[_-]?secret)\s*[:=]\s*["']?)[^\s"',;}]+/giu,
                    "$1[REDACTED]",
                );
            redacted ||= cleaned !== item;
            return cleaned;
        }
        if (Array.isArray(item)) {
            return item.map((v) => visit(v, depth + 1));
        }
        if (item && typeof item === "object") {
            return Object.fromEntries(
                Object.entries(item).map(([key, v]) => {
                    if (secretKey.test(key)) {
                        redacted = true;
                        return [key, "[REDACTED]"];
                    }
                    return [key, visit(v, depth + 1)];
                }),
            );
        }
        return item;
    };
    const result = visit(value, 0);
    return { value: result, redacted };
}
