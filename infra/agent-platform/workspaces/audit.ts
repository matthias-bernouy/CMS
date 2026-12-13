import { createHash } from "node:crypto";
import { join, resolve } from "node:path";
import { MongoClient } from "mongodb";
import { MongoQuotaStore } from "@bernouy/resource-quotas/mongo";
import { WorkspaceWorkerClient, connectWorkspaceWorker } from "@bernouy/sandbox/worker";
import { instanceDatabaseName } from "../../../packages/runtimes/ulvia-provider-server/src/runtime/stores/storageRoots";
import { expect } from "bun:test";
const repository = resolve(import.meta.dir, "../../.."),
    root = join(repository, "artifacts/agent-system/visual"),
    plan = await Bun.file(join(root, "workspace-transition.json")).json(),
    proof = await Bun.file(join(root, "workspace-conversation-proof.json")).json(),
    allocation = await Bun.file(join(root, "allocation.json")).json(),
    credentials = await Bun.file(join(root, "administrator.json")).json();
process.umask(0o077);
if (plan.origin !== "http://agent-visual.localhost:18800" || !proof.passed) {
    throw new Error("Expected successful isolated proof");
}
const headers = { host: new URL(plan.origin).host, origin: plan.origin, "content-type": "application/json" };
const send = (path: string, method: string, input: unknown, cookie = "") =>
    fetch(`http://127.0.0.1:18800/.cms/call/${path}`, {
        method,
        headers: { ...headers, cookie },
        body: JSON.stringify(input),
        signal: AbortSignal.timeout(30000),
    });
const login = await send("ulvia/cms.access/login-password", "POST", credentials);
expect(login.status).toBe(200);
const cookie = login.headers
    .getSetCookie()
    .map((value) => value.split(";")[0])
    .join("; ");
await login.body?.cancel();
const privateInput = { conversationId: proof.conversationId };
const anonymous = await send("ulvia/agents/agents/workspaces/get", "QUERY", privateInput);
expect([401, 403]).toContain(anonymous.status);
await anonymous.body?.cancel();
const direct = await send(
    "ulvia/sandbox/sandbox/workspaces/get",
    "QUERY",
    { workspaceId: proof.final.workspace.id },
    cookie,
);
expect(direct.status).toBe(403);
await direct.body?.cancel();
const read = await send("ulvia/agents/agents/workspaces/get", "QUERY", privateInput, cookie);
expect(read.status).toBe(200);
const view = await read.json();
expect(view.workspace.state).toBe("suspended");
expect(view.workspace.id).toBe(proof.final.workspace.id);
expect(view.operation).toBeNull();
const mongo = new MongoClient(allocation.mongoUrl);
await mongo.connect();
try {
    const instance = await mongo.db().collection("ulvia_provider_instances").findOne({ id: plan.instanceId });
    expect(instance?.status).toBe("ready");
    if (!instance) {
        throw new Error("Missing visual fixture");
    }
    const db = mongo.db(instanceDatabaseName(instance.storageKey));
    const fingerprint = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
    const pages = await db.collection("pages").find({}).sort({ _id: 1 }).limit(257).toArray();
    const collections = await db.collection("collection_installations").find({}).sort({ _id: 1 }).limit(257).toArray();
    expect(fingerprint(pages)).toBe(fingerprint(plan.before.pages));
    expect(fingerprint(collections)).toBe(fingerprint(plan.before.collections));
    const others = await mongo
        .db()
        .collection("ulvia_provider_instances")
        .find({ id: { $ne: instance.id } }, { projection: { id: 1, revision: 1, status: 1 } })
        .sort({ id: 1 })
        .limit(51)
        .toArray();
    expect(fingerprint(others)).toBe(fingerprint(plan.before.others));
    const ledger = await new MongoQuotaStore(db).get(instance.id);
    if (!ledger) {
        throw new Error("Missing explicit quota ledger");
    }
    const active = Object.fromEntries(
        ["sandbox.active", "browser.active", "llm.active", "sandbox.vcpus", "sandbox.memoryBytes"].map((name) => [
            name,
            ledger.reservations.reduce((sum, item) => sum + item.amounts[name as keyof typeof item.amounts], 0),
        ]),
    );
    expect(Object.values(active)).toEqual([0, 0, 0, 0, 0]);
    const jobs = await db
        .collection("system_jobs")
        .aggregate([{ $group: { _id: "$state", count: { $sum: 1 } } }])
        .toArray();
    expect(jobs.filter((row) => ["queued", "running", "uncertain"].includes(row._id))).toEqual([]);
    expect(await db.collection("agent_conversations").countDocuments({})).toBeGreaterThanOrEqual(
        plan.before.conversations,
    );
    const nodes = await Bun.file(plan.nodesFile).json(),
        node = nodes.nodes[0];
    const client = new WorkspaceWorkerClient((signal) => connectWorkspaceWorker(node.endpoint, signal));
    const worker = await client.status(AbortSignal.timeout(10000));
    expect(worker.active).toBe(0);
    expect(worker.retained).toBe(1);
    const result = {
        passed: true,
        instanceId: instance.id,
        conversationId: proof.conversationId,
        pagesUnchanged: true,
        collectionsUnchanged: true,
        otherInstancesUnchanged: true,
        anonymousRefused: true,
        directMachineAccessRefused: true,
        active,
        jobs,
        savedGeneration: view.workspace.savedGeneration,
        snapshotBytes: view.workspace.snapshotBytes,
        worker: { workerId: worker.workerId, active: worker.active, retained: worker.retained },
    };
    await Bun.write(join(root, "workspace-audit.json"), JSON.stringify(result, null, 2));
    console.log(JSON.stringify(result));
} finally {
    await mongo.close();
}
