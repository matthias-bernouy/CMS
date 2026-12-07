import { MongoClient } from "mongodb";
import type { Connection } from "../scenarios/client";

type SearchObservation = {
    status: number;
    ms: number;
    error: unknown;
    isError: boolean;
    mode?: string;
    degraded?: boolean;
    results: number;
    responseBody?: unknown;
};

export async function clearDerivedVectors(mongoUrl: string) {
    const client = new MongoClient(mongoUrl);
    let removed = 0;
    try {
        await client.connect();
        for (const { name } of (await client.db().admin().listDatabases()).databases) {
            const database = client.db(name);
            if (await database.listCollections({ name: "cms_documentation_vectors" }).hasNext()) {
                removed += (await database.collection("cms_documentation_vectors").deleteMany({})).deletedCount;
            }
        }
        return removed;
    } finally {
        await client.close();
    }
}

export async function searchProbe(
    connection: Connection,
    cmsUrl: string,
    index: number,
    filtered = false,
): Promise<SearchObservation> {
    const queries = [
        ["How do I verify a page before publishing?", "ulvia/cms.content"],
        ["How do I create a minimal collection with one panel?", "ulvia/cms.authoring"],
        ["Comment transmettre les octets d'un fichier privé ?", "ulvia/cms.files"],
    ];
    const [query, contractId] = queries[index % queries.length]!;
    const started = performance.now();
    try {
        const response = await fetch(`${cmsUrl}/.cms/call/ulvia/cms.installations/documentation/search`, {
            method: "QUERY",
            headers: {
                Authorization: `Bearer ${connection.token}`,
                "Content-Type": "application/json",
            },
            body: JSON.stringify({ query, limit: 3, ...(filtered ? { contractId } : {}) }),
            signal: AbortSignal.timeout(60_000),
        });
        const body = await response.json();
        return {
            status: response.status,
            ms: Math.round(performance.now() - started),
            error: body.error ?? null,
            isError: !response.ok,
            mode: body?.mode,
            degraded: body?.degraded,
            results: body?.results?.length ?? 0,
            ...(response.ok ? {} : { responseBody: body }),
        };
    } catch (error) {
        return {
            status: 0,
            ms: Math.round(performance.now() - started),
            error: String(error),
            results: 0,
            isError: true,
        };
    }
}
