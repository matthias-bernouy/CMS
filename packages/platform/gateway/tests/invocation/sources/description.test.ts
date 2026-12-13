import { expect, test } from "bun:test";
import { CatalogueSourceRouteResolver } from "@bernouy/cms-gateway/source";
import { routingFixture } from "./fixture";

test("selected native API metadata remains readable without runtime readiness and cannot become a dispatch route", async () => {
    const f = await routingFixture();
    const source = await f.add("example/notes");
    await f.review();
    f.replaceRow("example/notes", (row) => ({ ...row, installation: { ...row.installation, status: "disabled" } }));
    f.reset();
    const api = (await f.resolver.describe(f.scope, "example/notes"))!;
    expect(api.requested).toEqual({
        sourceId: source.release.sourceId,
        version: source.release.version,
        digest: source.digest,
    });
    expect(api.capabilities.map(({ definition }) => definition.id)).toContain("notes.available");
    expect(Object.keys(api).sort()).toEqual(["capabilities", "instanceId", "requested", "selectionState", "siteId"]);
    expect(f.calls.installation).toBe(0);
    expect(f.calls.authority).toBe(0);
    f.reset();
    expect(await f.resolver.describe(f.scope, "example/notes")).toEqual(api);
    expect(f.calls).toEqual({ metadata: 2, selections: 0, source: 0, installation: 0, authority: 0 });
    expect(await f.resolver.isCurrent(api as never)).toBe(false);
    await expect(f.resolver.resolve(f.scope, "example/notes")).rejects.toHaveProperty(
        "code",
        "installation_unavailable",
    );
});

test("native API description validates scope and identifiers before catalogue or mutable state IO", async () => {
    const f = await routingFixture();
    await expect(f.resolver.describe({ ...f.scope, instanceId: "foreign" }, "example/notes")).rejects.toThrow();
    await expect(f.resolver.describe(f.scope, "bad source")).rejects.toThrow();
    expect(f.calls).toEqual({ metadata: 0, selections: 0, source: 0, installation: 0, authority: 0 });
});

test("selected API metadata retains exact ancestor owners and refuses a changed selection head", async () => {
    const f = await routingFixture();
    const base = await f.add("example/base", {}, false);
    const pin = { sourceId: base.release.sourceId, version: base.release.version, digest: base.digest };
    const middle = await f.add("example/middle", { extends: pin, capabilities: [] }, false);
    await f.add("example/leaf", {
        extends: { sourceId: middle.release.sourceId, version: middle.release.version, digest: middle.digest },
        capabilities: [],
    });
    await f.review();
    expect(await f.resolver.describe(f.scope, "example/base")).toMatchObject({
        requested: pin,
        capabilities: [{ owner: pin, definition: { id: "notes.available" } }],
    });
    let reads = 0;
    const resolver = new CatalogueSourceRouteResolver({
        scope: f.scope,
        sources: f.catalogue,
        selections: {
            get: async () => f.state(),
            current: async () => {
                if (++reads === 2) {
                    await f.review();
                }
                return f.head();
            },
        },
        installations: {
            get: async () => {
                throw new Error("Metadata cannot load installations");
            },
            authorityState: async () => [],
        },
    });
    await expect(resolver.describe(f.scope, "example/leaf")).rejects.toHaveProperty("code", "stale_route");
});
