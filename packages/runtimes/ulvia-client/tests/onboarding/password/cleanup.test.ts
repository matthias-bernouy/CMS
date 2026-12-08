import { expect, test } from "bun:test";
import { connectWithPassword } from "../../../src/onboarding/password";
import { passwordSite, email, password, sessionCookie } from "./site";
import { token } from "../fixture";

test.each(["cancelled", "malformed", "persistence", "logout"])(
    "an uncommitted password authorization (%s) attempts token revocation and session cleanup",
    async (mode) => {
        const abort = new AbortController();
        let saved = false;
        const site = passwordSite({
            malformed: mode === "malformed",
            refused: mode === "logout" ? "/logout" : undefined,
            onCreate: mode === "cancelled" ? () => abort.abort() : undefined,
        });
        await expect(
            connectWithPassword({
                origin: "https://site.test",
                email,
                password,
                signal: abort.signal,
                fetch: site.fetch,
                connect: async () => {
                    if (mode === "persistence") {
                        throw Error("Disk unavailable");
                    }
                    saved = true;
                },
            }),
        ).rejects.toThrow();
        expect(saved).toBe(false);
        const revoked = site.calls.find((x) => x.path.endsWith("/assistant-token"));
        expect(revoked).toBeDefined();
        expect(site.calls.some((x) => x.path.endsWith("/logout"))).toBe(true);
        if (mode === "persistence") {
            expect(revoked!.headers.get("authorization")).toBe(`Bearer ${token}`);
            expect(revoked!.headers.get("cookie")).toBeNull();
        } else {
            expect(revoked!.headers.get("cookie")).toBe(sessionCookie);
        }
    },
);

test("authentication requests are origin-pinned, refuse redirects and bound response streams", async () => {
    let cancelled = false;
    let calls = 0;
    await expect(
        connectWithPassword({
            origin: "https://site.test",
            email,
            password,
            signal: new AbortController().signal,
            connect: async () => {
                throw Error("Unexpected save");
            },
            fetch: async (url, init) => {
                calls++;
                expect(String(url)).toStartWith("https://site.test/.cms/call/");
                expect(init?.redirect).toBe("error");
                return new Response(
                    new ReadableStream({
                        start(controller) {
                            controller.enqueue(new Uint8Array(16385));
                        },
                        cancel() {
                            cancelled = true;
                        },
                    }),
                );
            },
        }),
    ).rejects.toThrow();
    expect(cancelled).toBe(true);
    expect(calls).toBe(1);
});
