import { expect, test } from "bun:test";
import { NOOP_LOGGER } from "@bernouy/logging";
import EdgeCms from "cms-edge/EdgeCms";
import { CaptureRunner } from "./support/CaptureRunner";
test("the native agent UI serves private static presentation without creating a session or invoking capabilities", async () => {
    for (const basePath of ["/", "/tenant"]) {
        const runner = new CaptureRunner(basePath);
        let resolutions = 0;
        new EdgeCms({
            runner,
            logger: NOOP_LOGGER,
            resolveActor: async () => {
                resolutions++;
                return { kind: "anonymous" };
            },
            resourceHandler: async () => new Response(null, { status: 404 }),
        });
        const prefix = basePath === "/" ? "" : basePath;
        const document = await runner.endpointHandler(
            "GET",
            `${prefix}/.cms/agents`,
        )(new Request(`https://site.example${prefix}/.cms/agents`));
        expect(document.status).toBe(200);
        expect(document.headers.get("cache-control")).toBe("private, no-store");
        expect(document.headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
        expect(document.headers.get("content-security-policy")).not.toContain("unsafe-inline");
        expect(document.headers.has("set-cookie")).toBe(false);
        expect(await document.text()).toContain(`${prefix}/.cms/agents/app.asset.js`);
        const script = await runner.endpointHandler(
            "GET",
            `${prefix}/.cms/agents/app.asset.js`,
        )(new Request(`https://site.example${prefix}/.cms/agents/app.asset.js`));
        expect(script.headers.get("content-type")).toContain("text/javascript");
        expect(await script.text()).toContain('new URL("../call/", import.meta.url)');
        const archive = await runner.endpointHandler(
            "GET",
            prefix + "/.cms/agents/archive.asset.js",
        )(new Request("https://site.example" + prefix + "/.cms/agents/archive.asset.js"));
        expect(archive.headers.get("cache-control")).toBe("private, no-store");
        expect(await archive.text()).toContain("events.archived");
        expect(resolutions).toBe(0);
        expect(() => runner.endpointHandler("POST", `${prefix}/.cms/agents`)).toThrow();
    }
});
