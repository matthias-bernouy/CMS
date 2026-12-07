import { ClientCatalogueError } from "./error";
import type { ClientCatalogueRequest } from "./interfaces";

export async function pageItems<T>(items: readonly T[], identity: unknown, input: ClientCatalogueRequest) {
    const limit = input.limit ?? 20;
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 50 || (input.cursor?.length ?? 0) > 80) {
        throw new ClientCatalogueError("invalid_input", 400);
    }
    const bytes = new TextEncoder().encode(
        JSON.stringify([
            identity,
            input.contractId ?? null,
            input.capabilityId ?? null,
            input.query ?? null,
            input.includeInput ?? false,
        ]),
    );
    const digest = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)), (byte) =>
        byte.toString(16).padStart(2, "0"),
    ).join("");
    let offset = 0;
    if (input.cursor) {
        const match = /^([a-f0-9]{64}):(0|[1-9][0-9]{0,4})$/u.exec(input.cursor);
        if (!match) {
            throw new ClientCatalogueError("invalid_input", 400);
        }
        if (match[1] !== digest) {
            throw new ClientCatalogueError("revision_conflict", 409);
        }
        offset = Number(match[2]);
    }
    if (offset > items.length) {
        throw new ClientCatalogueError("invalid_input", 400);
    }
    return {
        catalogueDigest: `sha256:${digest}`,
        items: items.slice(offset, offset + limit),
        nextCursor: offset + limit < items.length ? `${digest}:${offset + limit}` : null,
    };
}
