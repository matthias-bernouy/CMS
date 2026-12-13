import { join } from "node:path";
import { canonicalizeIJson } from "@bernouy/ulvia-sources/language/protocol";
import { MongoProviderManifestCatalogue } from "@bernouy/repository/providers/mongo";
import { MongoReleaseCatalogue } from "@bernouy/repository/contracts/mongo";
import { visualFixture } from "./fixture";
import { bundledBootstrapSources } from "../../../src/runtime/instances/system/bootstrap";
import { loadSystemArtifacts } from "../../../src/runtime/instances/system/artifacts";
const f = await visualFixture();
try {
    if (
        f.instance.status !== "ready" ||
        f.record.conversation.runs.at(-1)?.state === "running" ||
        f.record.conversation.runs.at(-1)?.usageUncertain
    ) {
        throw new Error("Finish and reconcile the fixture run before reviewing its system update");
    }
    const owner = JSON.parse(f.record.owner);
    if (owner[0] !== f.visual.instanceId || typeof owner[1] !== "string") {
        throw new Error("Invalid owning administrator");
    }
    const current = await loadSystemArtifacts(bundledBootstrapSources().providers);
    const request = async (suffix: string, value: unknown) => {
        const response = await fetch(
            `http://127.0.0.1:18803/ulvia/operator/instances/${encodeURIComponent(f.visual.instanceId)}/system${suffix}`,
            {
                method: "POST",
                headers: { authorization: `Bearer ${f.config.operatorToken}`, "content-type": "application/json" },
                body: JSON.stringify(value),
                signal: AbortSignal.timeout(120000),
                redirect: "error",
            },
        );
        if (!response.ok) {
            await response.body?.cancel();
            throw new Error(`Local system review failed (${response.status})`);
        }
        return response.json();
    };
    const login = await fetch("http://127.0.0.1:18800/.cms/call/ulvia/cms.access/login-password", {
        method: "POST",
        headers: { host: new URL(f.visual.origin).host, origin: f.visual.origin, "content-type": "application/json" },
        body: JSON.stringify(await Bun.file(join(f.root, "visual/administrator.json")).json()),
    });
    if (!login.ok) {
        await login.body?.cancel();
        throw new Error("Fresh fixture authentication required");
    }
    const administrator = await login.json();
    if (!administrator.administrator || typeof administrator.subjectId !== "string") {
        throw new Error("A current local administrator is required");
    }
    const input = {
        expectedRevision: f.instance.revision,
        administratorSub: administrator.subjectId,
        manifestDigest: current.plan.manifest.digest,
    };
    const review = await request("/plan", input);
    const changed = review.target.contracts.filter(
        (pin: { contractId: string; digest: string }) =>
            !review.source.contracts.some(
                (old: { contractId: string; digest: string }) =>
                    old.contractId === pin.contractId && old.digest === pin.digest,
            ),
    );
    if (
        review.source.contracts.length !== review.target.contracts.length ||
        changed.length !== 1 ||
        changed[0].contractId !== "ulvia/cms.authoring" ||
        changed[0].version !== "2.0.1"
    ) {
        throw new Error("The fixture review must change only the Authoring documentation patch");
    }
    const releases = new MongoReleaseCatalogue(f.db);
    const sourceAuthoring = review.source.contracts.find(
        (pin: { contractId: string }) => pin.contractId === "ulvia/cms.authoring",
    );
    const previousAuthoring = await releases.get(sourceAuthoring.contractId, sourceAuthoring.version);
    const nextAuthoring = current.contracts.find((item) => item.release.contractId === "ulvia/cms.authoring");
    if (
        !previousAuthoring ||
        !nextAuthoring ||
        canonicalizeIJson(previousAuthoring.admission.release.capabilities) !==
            canonicalizeIJson(nextAuthoring.release.capabilities)
    ) {
        throw new Error("This local update must preserve every capability definition exactly");
    }
    const catalogue = new MongoProviderManifestCatalogue(f.db, releases);
    const previous = await catalogue.get(review.source.manifest.providerId, review.source.manifest.version);
    if (!previous || previous.admission.digest !== review.source.manifest.digest) {
        throw new Error("Source manifest mismatch");
    }
    const permissions = (manifest: typeof current.manifest) => ({
        requires: manifest.requires,
        implementations: manifest.implementations.map(({ contractId, requires, delegation }) => ({
            contractId,
            requires,
            ...(delegation ? { delegation } : {}),
        })),
    });
    if (
        canonicalizeIJson(permissions(previous.admission.manifest)) !== canonicalizeIJson(permissions(current.manifest))
    ) {
        throw new Error("Documentation review must not expand execution or delegation permissions");
    }
    await Bun.write(join(f.root, "visual/system-docs-review.json"), JSON.stringify({ ...review, input }, null, 2));
    console.log(
        JSON.stringify({
            reviewed: true,
            instanceId: f.visual.instanceId,
            changed: changed.map((pin: { contractId: string; version: string }) => ({
                contractId: pin.contractId,
                version: pin.version,
            })),
            permissionsUnchanged: true,
            planDigest: review.planDigest,
        }),
    );
    if (Bun.argv.includes("--apply")) {
        const result = await request("", { ...input, planDigest: review.planDigest });
        console.log(
            JSON.stringify({ applied: true, instanceState: result.status ?? result.instance?.status ?? "inspect" }),
        );
    }
} finally {
    await f.mongo.close();
}
