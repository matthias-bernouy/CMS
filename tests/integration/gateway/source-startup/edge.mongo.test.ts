import { expect, test } from "bun:test";
import { contentMongo } from "../../content/mongo";
import { ordinarySourceHostFixture } from "../source-host/fixture";
import { createTenantContext } from "../../../../packages/runtimes/cms-edge-server/src/runtime/hosting/context";
import { readRuntimeEnv } from "../../../../packages/runtimes/cms-edge-server/src/runtimeEnv";
import { SOURCE_RUNTIME_REPORT_PATH } from "@bernouy/ulvia-sources/runtime";

const integration = process.env.ULVIA_RUN_SOURCES_MIGRATION_MONGO === "1" ? test : test.skip;

integration(
    "Edge uses its current tenant lease and native Access for setup, sessions, discovery and administration",
    async () => {
        const mongo = await contentMongo();
        try {
            const f = await ordinarySourceHostFixture(mongo.url, undefined, "fresh");
            try {
                const route = (await f.hosting.routing.resolve("control.localhost"))!;
                const env = readRuntimeEnv({
                    CMS_HOSTING_PROVIDER_URL: f.origin,
                    CMS_HOSTING_EDGE_SECRET: "edge-test-secret".repeat(3),
                });
                const edge = await createTenantContext(env, route, f.hosting.routing);
                try {
                    const call = (path: string, init?: RequestInit) =>
                        edge.handle(new Request(route.origin + path, init));
                    const failed = await fetch(f.origin + SOURCE_RUNTIME_REPORT_PATH, {
                        headers: { "x-ulvia-edge-lease": "untrusted" },
                    });
                    expect(failed.status).toBe(401);
                    const home = await call("/");
                    expect(home.status).toBe(303);
                    expect(home.headers.get("location")).toBe("/.cms/setup");
                    const selections = "/.cms/call/ulvia/cms.installations/sources/selections/get";
                    const anonymous = await call(selections, {
                        headers: { "x-ulvia-edge-telemetry": "1", "x-ulvia-edge-lease": "bogus" },
                    });
                    expect([401, 403]).toContain(anonymous.status);
                    const login = await call("/.cms/call/ulvia/cms.access/login-password", {
                        method: "POST",
                        headers: { "content-type": "application/json", origin: route.origin },
                        body: JSON.stringify({
                            email: "operator@example.test",
                            password: "protected-operator-password",
                        }),
                    });
                    expect(login.status).toBe(200);
                    const cookie = login.headers
                        .getSetCookie()
                        .map((row) => row.split(";")[0])
                        .join("; ");
                    expect(cookie.startsWith("cms-session=")).toBeTrue();
                    const headers = { cookie, origin: route.origin };
                    const state = await call(selections, { headers });
                    expect(state.status).toBe(200);
                    expect((await state.json()).selections.length).toBeGreaterThan(10);
                    const confused = await call(selections, {
                        headers: { ...headers, "x-ulvia-source-version": "1.0.0" },
                    });
                    expect(confused.status).toBe(401);
                    const catalogue = await call("/.cms/client/capabilities?contractId=ulvia%2Fcms.content", {
                        headers,
                    });
                    expect(catalogue.status).toBe(200);
                    const pages = await call("/.cms/call/ulvia/cms.content/pages/list", {
                        method: "QUERY",
                        headers: { ...headers, "content-type": "application/json" },
                        body: '{"limit":25}',
                    });
                    expect(pages.status).toBe(200);
                    expect(f.sourceRequests).toContain("/pages/list");
                    const settings = "/.cms/call/ulvia/cms.installations/initialization/repository";
                    const before = await (await call(settings, { headers })).json();
                    const url = "https://registry.example.test";
                    const changed = await call(settings, {
                        method: "POST",
                        headers: { ...headers, "content-type": "application/json" },
                        body: JSON.stringify({ expectedRevision: before.revision, url }),
                    });
                    const current = (await f.instances.get(f.instance.id))!;
                    expect(current.repository).toEqual({ configured: true, url });
                    expect(current.revision).toBe(before.revision + 1);
                    expect(changed.status, await changed.clone().text()).toBe(200);
                    expect(await changed.json()).toMatchObject({ configured: true, url, revision: current.revision });
                    const stale = await fetch(f.origin + settings, {
                        headers: { ...headers, "x-ulvia-edge-lease": route.controlLease },
                    });
                    expect(stale.status).toBe(401);
                    const renewed = (await f.hosting.routing.resolve("control.localhost"))!;
                    const next = await createTenantContext(env, renewed, f.hosting.routing);
                    try {
                        f.nativeHost().repositoryCreation = {
                            read: (instance) => f.provisioner.repositoryCreation(instance),
                            create: async (instance, revision, sub) => {
                                const { source, target } = await f.nativeHost().registryPlan(instance);
                                return f.provisioner.createRepository(instance.id, source, target, revision, sub);
                            },
                        };
                        const created = await next.handle(
                            new Request(route.origin + settings + "/create", {
                                method: "POST",
                                headers: { ...headers, "content-type": "application/json" },
                                body: JSON.stringify({ expectedRevision: current.revision }),
                            }),
                        );
                        expect(created.status, await created.clone().text()).toBe(200);
                        expect(await created.json()).toMatchObject({
                            configured: true,
                            url: route.origin,
                            repositoryEnabled: true,
                            creationStatus: "succeeded",
                        });
                    } finally {
                        await next.close();
                    }
                } finally {
                    await edge.close();
                }
            } finally {
                await f.close();
            }
        } finally {
            await mongo.close();
        }
    },
    120000,
);
