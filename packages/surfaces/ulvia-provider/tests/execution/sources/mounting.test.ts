import { expect, test } from "bun:test";
import { createOfficialSource, loadOfficialSourceInventory } from "@bernouy/ulvia-provider/sources";
import { signSourceInvocationToken } from "@bernouy/cms-gateway/source/protocol";
import type { SourceRuntime } from "@bernouy/ulvia-sdk/runtime";
import { officialSourceFixture } from "./fixture";
import { contentPorts } from "../../capabilities/content/mount";

const SECRET = "official-native-content-test-signing-key-with-adequate-length";
async function fixture(instanceId = "cms:content-a") {
    const build = (await loadOfficialSourceInventory()).implementations.find(
        ({ source }) => source.release.sourceId === "ulvia/cms.content",
    )!;
    const native = await officialSourceFixture(build, `${SECRET}:${instanceId}`, { instanceId, siteId: "default" });
    const ports = contentPorts();
    native.options.authorize = async ({ claims }) => claims.actor.kind === "administrator";
    return { ...native, build, ports };
}
function call(
    runtime: SourceRuntime,
    f: Awaited<ReturnType<typeof fixture>>,
    capabilityId: string,
    path: string,
    method: string,
    input: unknown,
    foreign = false,
) {
    const claims = f.claims(capabilityId, {
        actor: { kind: "administrator", subjectId: "private-content-alias" },
        ...(foreign ? { instanceId: "cms:foreign" } : {}),
    });
    return runtime.fetch(
        new Request(`https://content.test${path}`, {
            method,
            headers: {
                authorization: `Bearer ${signSourceInvocationToken(f.secret, claims)}`,
                "x-ulvia-request-id": claims.requestId,
                "content-type": "application/json",
            },
            body: JSON.stringify(input),
        }),
    );
}

test("the official Content Source mounts alone, writes through native signed calls and refuses foreign CMS writes before authority IO", async () => {
    const first = await fixture();
    const second = await fixture("cms:content-b");
    const firstRuntime = await createOfficialSource(
        first.pin,
        new Proxy(first.ports, {
            get(target, property, receiver) {
                if (["users", "secrets", "emailer", "authoring", "formsServices"].includes(String(property))) {
                    throw new Error("Unselected Source service projection");
                }
                return Reflect.get(target, property, receiver);
            },
        }),
        first.options,
    );
    const secondRuntime = await createOfficialSource(second.pin, second.ports, second.options);
    const created = await call(firstRuntime, first, "pages.create", "/pages/create", "POST", {
        path: "/native",
        title: "Native Content",
    });
    expect(created.status).toBe(201);
    expect((await created.json()).path).toBe("/native");
    const neighbourBefore = { ...second.reads };
    expect(
        (
            await call(secondRuntime, first, "pages.create", "/pages/create", "POST", {
                path: "/stolen",
                title: "Stolen tenant token",
            })
        ).ok,
    ).toBe(false);
    expect(second.reads).toEqual(neighbourBefore);
    const before = { ...first.reads };
    const refused = await call(
        firstRuntime,
        first,
        "pages.create",
        "/pages/create",
        "POST",
        { path: "/foreign", title: "Foreign Content" },
        true,
    );
    expect(refused.ok).toBe(false);
    expect(first.reads).toEqual(before);
    expect(
        (
            await call(firstRuntime, first, "pages.create", "/pages/create", "POST", {
                path: "invalid",
                title: "Invalid Content",
            })
        ).ok,
    ).toBe(false);
    const list = await call(firstRuntime, first, "pages.list", "/pages/list", "QUERY", { limit: 10 });
    expect(list.status).toBe(200);
    expect((await list.json()).items.map(({ path }: { path: string }) => path)).toEqual(["/native"]);
    const neighbour = await call(secondRuntime, second, "pages.list", "/pages/list", "QUERY", { limit: 10 });
    expect((await neighbour.json()).items).toEqual([]);
});

test("the official Source facade captures host policy before async loading and rejects unknown pins or cluster logs in CMS scope", async () => {
    const f = await fixture();
    f.options.authorize = async () => false;
    const mounting = createOfficialSource(f.pin, f.ports, f.options);
    f.options.authorize = async () => true;
    const runtime = await mounting;
    expect(
        (await call(runtime, f, "pages.create", "/pages/create", "POST", { path: "/denied", title: "Denied Content" }))
            .status,
    ).toBe(403);
    const untouched = new Proxy(
        {},
        {
            get() {
                throw new Error("Services must not be projected");
            },
        },
    );
    await expect(
        createOfficialSource({ ...f.pin, digest: `sha256:${"a".repeat(64)}` }, untouched, f.options),
    ).rejects.toThrow("Unsupported official Source");
    for (const id of ["ulvia/cluster.logs", "ulvia/agents.operator"]) {
        const cluster = (await loadOfficialSourceInventory()).implementations.find(
            ({ source }) => source.release.sourceId === id,
        )!.source;
        await expect(
            createOfficialSource(
                { sourceId: cluster.release.sourceId, version: cluster.release.version, digest: cluster.digest },
                untouched,
                f.options,
            ),
        ).rejects.toThrow("Operator Sources cannot be offered");
    }
});
