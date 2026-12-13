import type { MongoClient } from "mongodb";

/** Count all connections of the isolated ordinary host without exporting profile inputs or credentials. */
export async function measureOrdinarySourceCall(client: MongoClient, tenant: string, action: () => Promise<void>) {
    const databases = [client.db(), client.db(tenant)];
    const enabled = [];
    let start: Date;
    try {
        for (const db of databases) {
            const collections = db.listCollections({ name: "system.profile" });
            try {
                if (!(await collections.hasNext())) {
                    await db.createCollection("system.profile", { capped: true, size: 32 * 1024 * 1024 });
                }
            } finally {
                await collections.close();
            }
            await db.command({ profile: 2 });
            enabled.push(db);
        }
        start = new Date();
        await action();
    } finally {
        for (const db of enabled) {
            await db.command({ profile: 0 });
        }
    }
    const counts = {
        reads: 0,
        writes: 0,
        sourceMetadata: 0,
        responseBytes: 0,
        writeCollections: {} as Record<string, number>,
    };
    for (const db of databases) {
        const rows = await db
            .collection("system.profile")
            .find(
                { ts: { $gte: start } },
                {
                    projection: {
                        op: 1,
                        responseLength: 1,
                        "command.find": 1,
                        "command.aggregate": 1,
                        "command.getMore": 1,
                        "command.insert": 1,
                        "command.update": 1,
                        "command.delete": 1,
                        "command.findAndModify": 1,
                    },
                },
            )
            .limit(2049)
            .toArray();
        if (rows.length > 2048) {
            throw new Error("Ordinary Source measurement exceeds its profile bound");
        }
        for (const row of rows) {
            const command = row.command ?? {};
            if (command.find || command.aggregate || command.getMore) {
                counts.reads++;
                counts.responseBytes += row.responseLength ?? 0;
            }
            if (command.insert || command.update || command.delete || command.findAndModify) {
                counts.writes++;
                const collection = command.insert ?? command.update ?? command.delete ?? command.findAndModify;
                counts.writeCollections[collection] = (counts.writeCollections[collection] ?? 0) + 1;
            }
            if (["cms_source_heads", "cms_source_artifacts"].includes(command.find ?? command.aggregate)) {
                counts.sourceMetadata++;
            }
        }
    }
    return counts;
}

/** Queries are safe to repeat; bounded quiet samples exclude concurrent journal/observation flushes. */
export async function measureQuietOrdinarySourceQuery(
    client: MongoClient,
    tenant: string,
    action: () => Promise<void>,
) {
    for (let attempt = 0; attempt < 3; attempt++) {
        const counts = await measureOrdinarySourceCall(client, tenant, action);
        if (counts.writes === 0) {
            return counts;
        }
        console.info("ordinary-source-host.concurrent-writes", JSON.stringify(counts.writeCollections));
    }
    throw new Error("Ordinary Source query did not yield a write-free measurement window");
}
