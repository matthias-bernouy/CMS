import { clientOrigin } from "@bernouy/ulvia-client";

async function json(response: Response): Promise<Record<string, unknown>> {
    const reader = response.body?.getReader();
    if (!reader) {
        throw new Error("Missing authentication response");
    }
    const chunks: Uint8Array[] = [];
    let size = 0;
    try {
        for (;;) {
            const part = await reader.read();
            if (part.done) {
                break;
            }
            size += part.value.byteLength;
            if (size > 16384) {
                throw new Error("Authentication response exceeds its bound");
            }
            chunks.push(part.value);
        }
        const value = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        if (!value || typeof value !== "object" || Array.isArray(value)) {
            throw new Error("Invalid authentication response");
        }
        return value;
    } finally {
        await reader.cancel().catch(() => undefined);
        reader.releaseLock();
    }
}

/** Passwords and session cookies stay in memory; only the validated PAT is persisted. */
export async function connectWithPassword(options: {
    origin: string;
    email: string;
    password: string;
    signal: AbortSignal;
    connect: (token: string) => Promise<void>;
    fetch?: typeof fetch;
}) {
    const origin = clientOrigin(options.origin);
    if (
        options.email.length > 320 ||
        !/^[^\s@]+@[^\s@]+$/u.test(options.email) ||
        !options.password.length ||
        options.password.length > 4096
    ) {
        throw new Error("Invalid sign-in input");
    }
    let cookie = "",
        token = "",
        tokenId = "",
        committed = false;
    const request = async (path: string, method: string, body?: unknown, cleanup = false) => {
        const response = await (options.fetch ?? fetch)(origin + "/.cms/call/ulvia/cms.access" + path, {
            method,
            headers: {
                origin,
                "content-type": "application/json",
                ...(cookie ? { cookie } : token ? { authorization: `Bearer ${token}` } : {}),
            },
            ...(body === undefined ? {} : { body: JSON.stringify(body) }),
            redirect: "error",
            signal: cleanup ? AbortSignal.timeout(5000) : AbortSignal.any([options.signal, AbortSignal.timeout(8000)]),
        });
        if (path === "/login-password") {
            const cookies = response.headers.getSetCookie();
            cookie = cookies.map((value) => value.split(";")[0]).join("; ");
            if (cookies.length > 8 || cookie.length > 8192) {
                await response.body?.cancel();
                cookie = "";
                throw new Error("Invalid session cookies");
            }
        }
        if (!response.ok) {
            await response.body?.cancel();
            throw new Error("Authentication request refused");
        }
        return json(response);
    };
    try {
        options.signal.throwIfAborted();
        const account = await request("/login-password", "POST", { email: options.email, password: options.password });
        if (account.administrator !== true || !cookie) {
            throw new Error("Administrator access required");
        }
        options.signal.throwIfAborted();
        const expiresAt = new Date(Date.now() + 30 * 24 * 3600000).toISOString();
        const created = await request("/personal-access-tokens", "POST", { name: "Ulvia assistant", expiresAt });
        const metadata = created.metadata as Record<string, unknown> | undefined;
        tokenId = typeof metadata?.id === "string" && /^[A-Za-z0-9_-]{1,96}$/u.test(metadata.id) ? metadata.id : "";
        token =
            typeof created.token === "string" && /^pat_[A-Za-z0-9_-]{43}$/u.test(created.token) ? created.token : "";
        if (!token || !tokenId || metadata?.expiresAt !== expiresAt) {
            throw new Error("Invalid assistant authorization");
        }
        options.signal.throwIfAborted();
        const closed = await request("/logout", "POST", {});
        if (closed.cleared !== true) {
            throw new Error("Session closure not confirmed");
        }
        cookie = "";
        options.signal.throwIfAborted();
        await options.connect(token);
        committed = true;
    } finally {
        if (!committed && tokenId) {
            await request(`/personal-access-tokens/${encodeURIComponent(tokenId)}`, "DELETE", undefined, true).catch(
                () => undefined,
            );
        }
        if (cookie) {
            await request("/logout", "POST", {}, true).catch(() => undefined);
        }
    }
}
