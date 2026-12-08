import { token } from "../fixture";

export const email = "admin@site.test",
    password = "test-password-never-saved",
    sessionCookie = "ulvia_session=private-session";
export function passwordSite(
    options: { administrator?: boolean; refused?: string; malformed?: boolean; onCreate?: () => void } = {},
) {
    const calls: { path: string; headers: Headers; body: Record<string, unknown> }[] = [];
    const fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
        const path = new URL(String(input)).pathname;
        const body = init?.body ? JSON.parse(String(init.body)) : {};
        calls.push({ path, headers: new Headers(init?.headers), body });
        if (options.refused && path.endsWith(options.refused)) {
            return Response.json({ error: { code: password + token } }, { status: 401 });
        }
        if (path.endsWith("/login-password")) {
            return Response.json(
                { administrator: options.administrator ?? true },
                { headers: { "set-cookie": sessionCookie + "; Path=/; HttpOnly; Secure" } },
            );
        }
        if (path.endsWith("/personal-access-tokens")) {
            options.onCreate?.();
            return Response.json({
                token: options.malformed ? "invalid" : token,
                metadata: { id: "assistant-token", expiresAt: body.expiresAt },
            });
        }
        if (path.endsWith("/logout")) {
            return Response.json({ cleared: true });
        }
        if (path.endsWith("/assistant-token")) {
            return Response.json({ revoked: true });
        }
        return Response.json({ items: [], nextCursor: null });
    };
    return { calls, fetch };
}
