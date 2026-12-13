import { join } from "node:path";
import { canonicalizeIJson } from "@bernouy/ulvia-sources/language/protocol";
import { visualFixture } from "./fixture";
import { bundledBootstrapSources } from "../../../src/runtime/instances/system/bootstrap";
import { loadSystemArtifacts } from "../../../src/runtime/instances/system/artifacts";
const f = await visualFixture();
const same = (a: unknown, b: unknown) => canonicalizeIJson(a) === canonicalizeIJson(b);
try {
    if (
        f.instance.status !== "ready" ||
        (await f.db
            .collection("agent_conversations")
            .findOne({ scope: f.visual.instanceId, leaseUntil: { $gt: Date.now() } }))
    ) {
        throw new Error("An active conversation prevents this test transition");
    }
    if (await f.db.collection("system_jobs").findOne({ state: { $in: ["queued", "running", "uncertain"] } })) {
        throw new Error("Reconcile execution jobs before this transition");
    }
    const current = await loadSystemArtifacts(bundledBootstrapSources().providers);
    if (current.manifest.version !== "2.7.0") {
        throw new Error("Exact Studio build required");
    }
    const login = await fetch("http://127.0.0.1:18800/.cms/call/ulvia/cms.access/login-password", {
        method: "POST",
        redirect: "error",
        headers: { host: new URL(f.visual.origin).host, origin: f.visual.origin, "content-type": "application/json" },
        body: JSON.stringify(await Bun.file(join(f.root, "visual/administrator.json")).json()),
    });
    if (!login.ok) {
        throw new Error(`Fresh authentication refused (${login.status})`);
    }
    const administrator = await login.json();
    if (!administrator.administrator || typeof administrator.subjectId !== "string") {
        throw new Error("Administrator required");
    }
    const input = {
        expectedRevision: f.instance.revision,
        administratorSub: administrator.subjectId,
        manifestDigest: current.plan.manifest.digest,
    };
    const request = async (suffix: string, value: unknown) => {
        const response = await fetch(
            `http://127.0.0.1:18803/ulvia/operator/instances/${encodeURIComponent(f.visual.instanceId)}/system${suffix}`,
            {
                method: "POST",
                redirect: "error",
                signal: AbortSignal.timeout(120000),
                headers: { authorization: `Bearer ${f.config.operatorToken}`, "content-type": "application/json" },
                body: JSON.stringify(value),
            },
        );
        if (!response.ok) {
            throw new Error(
                `Studio transition refused (${response.status}): ${(await response.text()).slice(0, 1000)}`,
            );
        }
        return response.json();
    };
    const review = await request("/plan", input);
    const previous = review.source.contracts.find((pin: { contractId: string }) => pin.contractId === "ulvia/agents");
    const next = review.target.contracts.find((pin: { contractId: string }) => pin.contractId === "ulvia/agents");
    if (
        review.source.manifest.version !== "2.6.0" ||
        previous?.version !== "1.1.0" ||
        next?.version !== "1.2.0" ||
        !same(
            review.source.contracts.filter((pin: { contractId: string }) => pin.contractId !== "ulvia/agents"),
            review.target.contracts.filter((pin: { contractId: string }) => pin.contractId !== "ulvia/agents"),
        )
    ) {
        throw new Error("Only the reviewed Agent user-rights transition is authorized");
    }
    await Bun.write(join(f.root, "visual/studio-system-review.json"), JSON.stringify({ input, review }, null, 2));
    console.log(
        JSON.stringify({
            reviewed: true,
            instanceId: f.visual.instanceId,
            from: previous.version,
            to: next.version,
            otherContractsUnchanged: true,
        }),
    );
    if (Bun.argv.includes("--apply")) {
        const result = await request("", { ...input, planDigest: review.planDigest });
        console.log(JSON.stringify({ applied: true, status: result.status ?? result.instance?.status }));
    }
} finally {
    await f.mongo.close();
}
