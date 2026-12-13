import { MongoClient } from "mongodb";
import { MongoQuotaStore } from "@bernouy/resource-quotas/mongo";
import { expect } from "bun:test";
import { join, resolve } from "node:path";
const root = process.env.ULVIA_APPLICATION_DIRECTORY ?? resolve(import.meta.dir, "../../../artifacts/agent-system");
const config = await Bun.file(join(root, "configuration.json")).json();
const allocation = await Bun.file(join(root, "allocation.json")).json();
const credentials = await Bun.file(join(root, "administrator.json")).json();
const send = (path: string, method: string, input: unknown, cookie = "") =>
    fetch(new URL(path, `http://127.0.0.1:${new URL(config.origin).port}`), {
        method,
        headers: {
            host: new URL(config.origin).host,
            origin: config.origin,
            cookie,
            ...(input === undefined ? {} : { "content-type": "application/json" }),
        },
        ...(input === undefined ? {} : { body: JSON.stringify(input) }),
        signal: AbortSignal.timeout(30000),
    });
const login = await send("/.cms/call/ulvia/cms.access/login-password", "POST", credentials);
expect(login.status).toBe(200);
const cookie = login.headers
    .getSetCookie()
    .map((value) => value.split(";")[0])
    .join("; ");
await login.body?.cancel();
for (const [path, method, input] of [
    ["ulvia/sandbox/sandbox/environments/get", "QUERY", { environmentId: crypto.randomUUID() }],
    ["ulvia/llm/llm/models/list", "GET", undefined],
] as const) {
    const denied = await send(`/.cms/call/${path}`, method, input, cookie);
    expect(denied.status).toBe(403);
    await denied.body?.cancel();
}
const mongo = new MongoClient(allocation.mongoUrl);
await mongo.connect();
try {
    const instance = await mongo
        .db()
        .collection("ulvia_provider_instances")
        .findOne({ id: config.instanceId }, { projection: { storageKey: 1, cmsUrl: 1, status: 1 } });
    expect(instance?.status).toBe("ready");
    expect(instance?.cmsUrl).toBe(config.origin);
    if (!instance || !/^[a-z0-9][a-z0-9-]{0,62}$/u.test(instance.storageKey)) {
        throw new Error("Invalid audit target");
    }
    const db = mongo.db(`ulvia_${instance.storageKey.replaceAll("-", "_")}`);
    const store = new MongoQuotaStore(db);
    const deadline = Date.now() + 130000;
    let ledger;
    for (;;) {
        ledger = await store.get(config.instanceId);
        if (!ledger) {
            throw new Error("Missing explicit quota allocation");
        }
        if (!ledger.reservations.some((row) => row.amounts["llm.active"] > 0)) {
            break;
        }
        if (Date.now() > deadline) {
            throw new Error("Inference reservation remains active or uncertain");
        }
        await Bun.sleep(2000);
    }
    const active = Object.fromEntries(
        [
            "sandbox.active",
            "browser.active",
            "llm.active",
            "sandbox.vcpus",
            "sandbox.memoryBytes",
            "llm.mediaBytes",
        ].map((name) => [
            name,
            ledger.reservations.reduce((sum, row) => sum + (row.amounts[name as keyof typeof row.amounts] ?? 0), 0),
        ]),
    );
    expect(Object.values(active)).toEqual([0, 0, 0, 0, 0, 0]);
    const jobs = await db
        .collection("system_jobs")
        .aggregate([{ $group: { _id: "$state", count: { $sum: 1 } } }])
        .toArray();
    expect(jobs.filter((row) => ["queued", "running", "uncertain"].includes(row._id))).toEqual([]);
    const projected = await db
        .collection("agent_conversations")
        .findOne({ scope: config.instanceId }, { projection: { head: 1, payload: 1 } });
    const headBytes = Buffer.byteLength(JSON.stringify(projected?.head)),
        payloadBytes = Buffer.byteLength(JSON.stringify(projected?.payload));
    expect(headBytes).toBeLessThan(payloadBytes);
    const proof = {
        passed: true,
        ordinaryAdministratorCannotUseMachineContracts: true,
        active,
        jobs,
        headProjectionBytes: headBytes,
        fullTranscriptCiphertextBytes: payloadBytes,
    };
    await Bun.write(join(root, "resource-audit.json"), JSON.stringify(proof, null, 2));
    console.log(JSON.stringify(proof));
} finally {
    await mongo.close();
}
