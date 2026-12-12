import { expect, test } from "bun:test";
import { executionFixture } from "./fixture";

test("native execution retains concrete and exact ancestor identities; owner denials cannot be bypassed", async () => {
    const f = await executionFixture();
    const base = (await f.resolver.resolve(f.scope, "example/notes"))!.requested;
    const middle = await f.add("example/middle", { extends: base, capabilities: [] }, false);
    await f.add("example/alternative", {
        extends: { sourceId: middle.release.sourceId, version: middle.release.version, digest: middle.digest },
        capabilities: [],
    });
    f.selections.splice(0, 1);
    await f.review();
    const gateway = f.gateway();
    expect(await gateway.invoke(f.invocation)).toMatchObject({ kind: "success", output: true });
    expect(f.hooks.last!.route.source.release.sourceId).toBe("example/alternative");
    expect(f.hooks.last!.route.requested).toEqual(base);
    for (const denied of ["example/notes", "example/alternative"]) {
        await f.review({
            default: "allow-selected",
            denied: [{ sourceId: denied, capabilityId: f.invocation.capabilityId }],
        });
        for (const sourceId of ["example/notes", "example/middle", "example/alternative"]) {
            await expect(gateway.invoke({ ...f.invocation, sourceId })).rejects.toHaveProperty(
                "code",
                "not_authorized",
            );
        }
    }
    expect(f.effects()).toBe(1);
});

test("machine dependencies grant the requested ancestor API without granting every concrete alias", async () => {
    const f = await executionFixture();
    const base = (await f.resolver.resolve(f.scope, "example/notes"))!.requested;
    await f.add("example/alternative", { extends: base, capabilities: [] });
    f.selections.splice(0, 1);
    const caller = await f.add("example/caller", {
        requires: [
            {
                sourceId: base.sourceId,
                capabilityId: f.invocation.capabilityId,
                versionRange: "^1.0.0",
                optional: false,
            },
        ],
    });
    await f.review();
    const actor = {
        kind: "source" as const,
        source: { sourceId: caller.release.sourceId, version: caller.release.version, digest: caller.digest },
        installationId: "retained-installation",
        credentialFingerprint: `sha256:${"a".repeat(64)}`,
    };
    const gateway = f.gateway();
    expect(await gateway.invoke({ ...f.invocation, actor })).toMatchObject({ kind: "success", output: true });
    await expect(gateway.invoke({ ...f.invocation, sourceId: "example/alternative", actor })).rejects.toHaveProperty(
        "code",
        "not_authorized",
    );
    f.hooks.beforeFence = async () => {
        f.replaceRow(caller.release.sourceId, (row) => ({
            ...row,
            revision: row.revision + 1,
            installation: { ...row.installation, status: "revoked" },
        }));
    };
    await expect(gateway.invoke({ ...f.invocation, actor })).rejects.toHaveProperty("code", "stale_route");
    expect(f.effects()).toBe(1);
});
