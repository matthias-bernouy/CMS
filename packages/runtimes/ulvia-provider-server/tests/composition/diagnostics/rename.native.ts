import { join } from "node:path";
import { createHash } from "node:crypto";
import { canonicalizeIJson } from "@bernouy/ulvia-contracts/protocol";
import { MongoProviderManifestCatalogue } from "@bernouy/repository/providers/mongo";
import { MongoReleaseCatalogue } from "@bernouy/repository/contracts/mongo";
import { visualFixture } from "./fixture";
import { bundledBootstrapSources } from "../../../src/runtime/instances/system/bootstrap";
import { loadSystemArtifacts } from "../../../src/runtime/instances/system/artifacts";
const f = await visualFixture();
const same = (left: unknown, right: unknown) => canonicalizeIJson(left) === canonicalizeIJson(right);
try {
    const records = async () => {
        const rows = await f.db
            .collection("agent_conversations")
            .find(
                { scope: f.visual.instanceId },
                {
                    projection: { _id: 0, id: 1, owner: 1, revision: 1, payload: 1, leaseUntil: 1, usagePending: 1 },
                },
            )
            .sort({ id: 1 })
            .limit(101)
            .toArray();
        if (rows.length > 100 || rows.some((row) => row.usagePending || (row.leaseUntil ?? 0) > Date.now())) {
            throw new Error("An active or uncertain conversation prevents this test transition");
        }
        if (
            await f.db
                .collection("system_jobs")
                .findOne({ state: { $in: ["queued", "running", "uncertain"] } }, { projection: { id: 1 } })
        ) {
            throw new Error("Reconcile execution jobs before this transition");
        }
        return {
            count: rows.length,
            digest: createHash("sha256")
                .update(canonicalizeIJson(JSON.parse(JSON.stringify(rows))))
                .digest("hex"),
        };
    };
    const before = await records();
    const current = await loadSystemArtifacts(bundledBootstrapSources().providers);
    const login = await fetch("http://127.0.0.1:18800/.cms/call/ulvia/cms.access/login-password", {
        method: "POST",
        redirect: "error",
        headers: { host: new URL(f.visual.origin).host, origin: f.visual.origin, "content-type": "application/json" },
        body: JSON.stringify(await Bun.file(join(f.root, "visual/administrator.json")).json()),
    });
    if (!login.ok) {
        await login.body?.cancel();
        throw new Error("Fresh fixture administrator required");
    }
    const administrator = await login.json();
    if (!administrator.administrator || typeof administrator.subjectId !== "string") {
        throw new Error("Current administrator required");
    }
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
            await response.body?.cancel();
            throw new Error(`Identity transition refused (${response.status})`);
        }
        return response.json();
    };
    const input = {
        expectedRevision: f.instance.revision,
        administratorSub: administrator.subjectId,
        manifestDigest: current.plan.manifest.digest,
    };
    const review = await request("/plan", input);
    const old = review.source.contracts.find((pin: { contractId: string }) => pin.contractId === "ulvia/cms.agents");
    const next = review.target.contracts.find((pin: { contractId: string }) => pin.contractId === "ulvia/agents");
    if (
        !old ||
        old.version !== "1.1.1" ||
        !next ||
        next.version !== "1.0.0" ||
        !review.target.contracts.some(
            (pin: { contractId: string; digest: string }) =>
                pin.contractId === old.contractId && pin.digest === old.digest,
        )
    ) {
        throw new Error("Expected the explicit additive Agent identity transition only");
    }
    if (
        !same(
            review.source.contracts,
            review.target.contracts.filter((pin: { contractId: string }) => pin.contractId !== next.contractId),
        )
    ) {
        throw new Error("Other contract selections would change");
    }
    const releases = new MongoReleaseCatalogue(f.db);
    const previousRelease = await releases.get(old.contractId, old.version);
    const nextRelease = current.contracts.find((item) => item.release.contractId === next.contractId);
    if (
        !previousRelease ||
        !nextRelease ||
        previousRelease.admission.digest !== old.digest ||
        !same(previousRelease.admission.release.capabilities, nextRelease.release.capabilities)
    ) {
        throw new Error("Agent capability definitions changed during identity replacement");
    }
    const previous = await new MongoProviderManifestCatalogue(f.db, releases).get(
        review.source.manifest.providerId,
        review.source.manifest.version,
    );
    if (
        !previous ||
        previous.admission.digest !== review.source.manifest.digest ||
        !same(previous.admission.manifest.requires, current.manifest.requires)
    ) {
        throw new Error("Source manifest mismatch");
    }
    for (const claim of previous.admission.manifest.implementations) {
        if (
            !same(
                claim,
                current.manifest.implementations.find((item) => item.contractId === claim.contractId),
            )
        ) {
            throw new Error("Existing Provider implementation claims changed");
        }
    }
    const oldClaim = previous.admission.manifest.implementations.find((item) => item.contractId === old.contractId)!;
    const newClaim = current.manifest.implementations.find((item) => item.contractId === next.contractId)!;
    const policy = ({ contractId: _id, version: _version, digest: _digest, ...rest }: typeof newClaim) => rest;
    if (
        current.manifest.implementations.length !== previous.admission.manifest.implementations.length + 1 ||
        !same(policy(oldClaim), policy(newClaim))
    ) {
        throw new Error("Agent execution or delegation policy expanded");
    }
    await Bun.write(
        join(f.root, "visual/agents-identity-review.json"),
        JSON.stringify({ input, review, before }, null, 2),
    );
    console.log(
        JSON.stringify({
            reviewed: true,
            from: old.contractId,
            to: next.contractId,
            otherContractsUnchanged: true,
            executionPolicyUnchanged: true,
            conversations: before.count,
            planDigest: review.planDigest,
        }),
    );
    if (Bun.argv.includes("--apply")) {
        await request("", { ...input, planDigest: review.planDigest });
        const after = await records();
        if (!same(before, after)) {
            throw new Error("Conversation records changed; inspect without repeating the transition");
        }
        await Bun.write(
            join(f.root, "visual/agents-identity-applied.json"),
            JSON.stringify(
                {
                    passed: true,
                    from: old,
                    to: next,
                    conversationsPreserved: after.count,
                    planDigest: review.planDigest,
                },
                null,
                2,
            ),
        );
        console.log(JSON.stringify({ applied: true, conversationsPreserved: after.count }));
    }
} finally {
    await f.mongo.close();
}
