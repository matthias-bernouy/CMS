import { expect, test } from "bun:test";
import { SOURCE_RUNTIME_REPORT_PATH } from "@bernouy/ulvia-sources/runtime";
import { createSourceHostHandler, createSourceHostResource } from "@bernouy/ulvia-provider/sources";
import { sourceHostFixture } from "./fixture";

const reportRequest = (method = "GET", suffix = "") =>
    new Request(`https://source.test${SOURCE_RUNTIME_REPORT_PATH}${suffix}`, {
        method,
        headers: { authorization: "Bearer source-host-report-test-token", "x-ulvia-instance-id": "foreign-cms" },
    });

test("native reports expose only the authenticated code-owned Source/runtime/account, with strict methods and no tenant selectors", async () => {
    const f = await sourceHostFixture();
    const response = await f.handler(reportRequest());
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual(f.hooks.report);
    expect(f.hooks.releases).toBe(1);
    const head = await f.handler(reportRequest("HEAD"));
    expect(head.status).toBe(200);
    expect(head.body).toBeNull();
    expect(f.hooks.releases).toBe(2);
    const before = f.hooks.authenticatedReports;
    expect((await f.handler(reportRequest("POST"))).status).toBe(405);
    expect((await f.handler(reportRequest("GET", "?instanceId=foreign"))).status).toBe(400);
    expect(f.hooks.authenticatedReports).toBe(before);
    expect((await f.handler(new Request(`https://source.test${SOURCE_RUNTIME_REPORT_PATH}`))).status).toBe(401);
    expect(f.hooks.opens).toBe(2);
});

test("foreign reports and unsupported build versions stay private and release the runtime without granting authority", async () => {
    const f = await sourceHostFixture();
    const original = f.hooks.report;
    for (const patch of [
        { source: { ...original.source, digest: `sha256:${"b".repeat(64)}` } },
        { instanceId: "foreign-runtime" },
        { account: { id: "foreign-account", label: "Private" } },
        { build: { ...original.build, version: "999.0.0" } },
        { protocol: "ulvia-provider/v1" },
        { privateToken: "never-expose-this-token" },
    ]) {
        Object.assign(f.hooks, { report: { ...original, ...patch } });
        const response = await f.handler(reportRequest());
        expect(response.status).toBe(503);
        expect(await response.text()).toBe("");
    }
    expect(f.hooks.releases).toBe(6);
    Object.assign(f.hooks, { report: { ...original, status: "setup-required" } });
    expect(await (await f.handler(reportRequest())).json()).toHaveProperty("status", "setup-required");
});

test("resource and host authentication ports are captured before asynchronous setup", async () => {
    const f = await sourceHostFixture();
    const options = { ...f.options };
    const loading = createSourceHostResource(options);
    options.readReport = async () => {
        throw new Error("Replaced host report port");
    };
    const resource = await loading;
    const hostOptions = { ...f.hostOptions, authenticateReport: async () => f.lease(resource) };
    const handler = createSourceHostHandler(hostOptions);
    hostOptions.authenticateReport = async () => {
        throw new Error("Replaced authentication port");
    };
    const response = await handler(reportRequest());
    expect(response.status).toBe(200);
    await response.body?.cancel();
    const invalid = { ...f.options, scope: { ...f.options.scope, extra: true } };
    expect(() => createSourceHostResource(invalid)).toThrow("explicit native receiver scope");
});
