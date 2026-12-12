import type { ReleaseDigest } from "@bernouy/ulvia-sources/language";

export async function sourceDigest(canonicalJson: string): Promise<ReleaseDigest> {
    const bytes = new TextEncoder().encode(canonicalJson);
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
    return `sha256:${Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("")}`;
}
