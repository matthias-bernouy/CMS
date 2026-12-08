import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startBrowserConnection } from "../../src/onboarding";

export const token = `pat_${"b".repeat(43)}`;
export const previous = `pat_${"a".repeat(43)}`;
export const catalogue = () => Response.json({ items: [], nextCursor: null, catalogueDigest: "sha256:test" });

export async function fixture(options: { fetch?: typeof fetch; lifetimeMs?: number } = {}) {
    const directory = await mkdtemp(join(tmpdir(), "ulvia-browser-"));
    const session = await startBrowserConnection({
        origin: "https://site.test",
        configDirectory: directory,
        fetch: catalogue,
        ...options,
    });
    const target = new URL(session.url);
    return {
        ...session,
        directory,
        target,
        submit: (fields: Record<string, string> = {}, init: RequestInit = {}, cancel = false) =>
            fetch(session.url + (cancel ? "/cancel" : ""), {
                method: "POST",
                headers: { origin: target.origin },
                body: new URLSearchParams({
                    session: target.pathname.slice(1),
                    ...(fields.mode === "password" ? {} : { mode: "token", token }),
                    ...fields,
                }),
                ...init,
            }),
        cleanup: async () => {
            session.close();
            await rm(directory, { recursive: true, force: true });
        },
    };
}
