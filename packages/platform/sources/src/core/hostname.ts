import { resourceName, resourcePublisher } from "@bernouy/resource-identity";

/** Reversible short labels; long components use a domain-separated SHA-256 identity. */
export async function sourceHostname(sourceId: string): Promise<string> {
    return `${await label(resourceName(sourceId))}.${await label(resourcePublisher(sourceId))}.cluster`;
}

async function label(value: string): Promise<string> {
    const escaped = value.replaceAll("-", "--h").replaceAll(".", "--d");
    if (escaped.length <= 63) {
        return escaped;
    }
    const bytes = new TextEncoder().encode(`ulvia-source-hostname/v1\0${value}`);
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
    return `h-${base32(digest)}`;
}

function base32(bytes: Uint8Array): string {
    const alphabet = "abcdefghijklmnopqrstuvwxyz234567";
    let accumulator = 0;
    let bits = 0;
    let result = "";
    for (const byte of bytes) {
        accumulator = (accumulator << 8) | byte;
        bits += 8;
        while (bits >= 5) {
            bits -= 5;
            result += alphabet[(accumulator >>> bits) & 31];
        }
        accumulator &= (1 << bits) - 1;
    }
    if (bits) {
        result += alphabet[(accumulator << (5 - bits)) & 31];
    }
    return result;
}

export function assertSourceOrigin(origin: string, hostname: string): void {
    const url = new URL(origin);
    if (url.hostname.endsWith(".")) {
        throw new TypeError("Source origins require canonical DNS names without a trailing dot");
    }
    if (url.hostname.endsWith(".cluster") && url.hostname !== hostname) {
        throw new TypeError("A source cannot claim another source's cluster hostname");
    }
}

/** Only canonical DNS references are admitted; the .cluster suffix is owned by source identity. */
export async function assertSourceHostname(hostname: unknown, sourceId: string): Promise<void> {
    if (
        typeof hostname !== "string" ||
        hostname.length > 253 ||
        hostname.length < 3 ||
        !hostname.includes(".") ||
        !hostname.split(".").every((part) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/u.test(part)) ||
        new URL(`https://${hostname}`).hostname !== hostname ||
        /^[0-9.]+$/u.test(hostname)
    ) {
        throw new TypeError("Source hostname must be a canonical DNS name");
    }
    if (hostname.endsWith(".cluster") && hostname !== (await sourceHostname(sourceId))) {
        throw new TypeError("Cluster hostname must derive from the complete source identity");
    }
}
