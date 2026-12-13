import { expect, test } from "bun:test";
import { InMemoryContentRepository } from "@bernouy/content";
import { NOOP_LOGGER } from "@bernouy/logging";
import type { SourceGatewayInvocation } from "@bernouy/cms-gateway/source";
import { sourceHttpFixture } from "../../../../packages/platform/gateway/tests/http/sources/fixture";
import { sourceFixture } from "../../../../packages/platform/sources/tests/fixture";
import { configureNativeMaintenancePages } from "../../../../packages/runtimes/ulvia-provider-server/src/runtime/content/native/maintenance";
import {
    fixture,
    id,
    request,
} from "../../../../packages/runtimes/ulvia-provider-server/tests/provider-contracts/content/maintenance/fixture";

test("native maintenance renders only public immutable SVGs through the actual native HTTP binding", async () => {
    const definition = (await sourceFixture()).capabilities[0]!;
    const f = await sourceHttpFixture({
        capabilities: [
            {
                ...definition,
                output: { type: "binary", maxBytes: 65_536 },
                bindings: [
                    {
                        ...definition.bindings[0]!,
                        response: { ...definition.bindings[0]!.response, contentTypes: ["image/svg+xml"] },
                    },
                ],
            },
        ],
    });
    const pages = fixture().reopen(f.scope.siteId);
    const repo = new InMemoryContentRepository();
    await repo.insertPage(
        "/error",
        "Error",
        '<section><h1>Native maintenance</h1><svg cms-svg="/.cms/call/example/notes/available" role="img"></svg></section>',
    );
    const page = (await repo.getAllPages())[0]!;
    await repo.updatePage({ id: page.id, visible: true }, page.revision);
    const settings = await repo.getSystem();
    await repo.updateSystem({ site: { ...settings.site, visible: true, serverError: { pageId: page.id } } });
    const calls: SourceGatewayInvocation[] = [];
    let checks = 0;
    const warnings: unknown[] = [];
    configureNativeMaintenancePages(
        {
            repo,
            maintenancePages: pages,
            collections: {},
            logger: { ...NOOP_LOGGER, warn: (...args: unknown[]) => warnings.push(args) },
        } as never,
        {
            scope: f.scope,
            routes: f.resolver,
            invoker: {
                assertAuthorized: async () => {
                    checks++;
                },
                invoke: async (value: SourceGatewayInvocation) => {
                    calls.push(value);
                    return {
                        kind: "binary",
                        requestId: crypto.randomUUID(),
                        contentType: "image/svg+xml",
                        responseHeaders: { etag: '"v1"', "cache-control": "public, immutable" },
                        stream: new Response('<svg viewBox="0 0 24 24"><path d="M0 0"></path></svg>').body!,
                    };
                },
            },
        } as never,
        "https://site.test",
    );
    await pages.prepare(f.scope.siteId, id);
    expect(warnings).toEqual([]);
    const html = await (await pages.page(request(), id))!.text();
    expect(html).toContain("Native maintenance");
    expect(html).toContain('d="M0 0"');
    expect(checks).toBe(1);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({
        ...f.scope,
        sourceId: "example/notes",
        bindingId: "http",
        actor: { kind: "anonymous" },
    });
    expect(calls[0]).not.toHaveProperty("delegationTicket");
});
