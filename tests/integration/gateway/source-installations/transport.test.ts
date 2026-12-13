import { expect, test } from "bun:test";
import type { SourceGatewayDispatch } from "@bernouy/cms-gateway/source";
import { sourceResponseTimeout } from "../../../../packages/runtimes/ulvia-provider-server/src/runtime/gateway/native/sources/host/transport";
import { witnessFixture } from "./witness.fixture";

test("only direct administrator calls to known synchronous Source operations get a longer first-byte wait", async () => {
    const { dispatch } = await witnessFixture();
    const capability = dispatch.route.capabilities[0]!;
    const query = { effect: "query", execution: "sync" } as const;
    const command = { effect: "command", execution: "sync", sensitive: true, idempotency: "none" } as const;
    function request(
        sourceId: string,
        capabilityId: string,
        behavior: typeof command | typeof query,
    ): SourceGatewayDispatch {
        return {
            ...dispatch,
            sourceId,
            capabilityId,
            route: {
                ...dispatch.route,
                requested: { ...dispatch.route.requested, sourceId },
                capabilities: [{ ...capability, definition: { ...capability.definition, id: capabilityId, behavior } }],
            },
        };
    }
    const authoring = "ulvia/cms.authoring";
    const publish = request(authoring, "publish-collection", command);
    for (const [value, timeout] of [
        [publish, 120_000],
        [request("ulvia/cms.workflows", "definitions.publish", command), 30_000],
        [request("ulvia/cms.workflows", "definitions.validate", query), 30_000],
        [request("ulvia/cms.installations", "plan-collection-upgrade", query), 60_000],
        [request("ulvia/cms.content", "pages.capture", query), 30_000],
        [request("ulvia/cms.content", "examples.capture", query), 30_000],
        [request(authoring, "capture-prepared-example", query), 30_000],
    ] as const) {
        expect(sourceResponseTimeout(value)).toBe(timeout);
        expect(sourceResponseTimeout({ ...value, actor: { kind: "user", subjectId: "member" } })).toBe(15_000);
        expect(sourceResponseTimeout({ ...value, actor: { kind: "anonymous" } })).toBe(15_000);
        expect(sourceResponseTimeout({ ...value, rootRequestId: crypto.randomUUID() })).toBe(15_000);
        expect(sourceResponseTimeout({ ...value, leaseExpiresAt: Date.now() + 1000 })).toBe(15_000);
    }
    expect(sourceResponseTimeout({ ...publish, sourceId: "external/authoring" })).toBe(15_000);
    expect(sourceResponseTimeout(request(authoring, "publish-collection-operation", command))).toBe(15_000);
    expect(sourceResponseTimeout(request(authoring, "publish-collection", query))).toBe(15_000);
    expect(sourceResponseTimeout(request("external/authoring", "publish-collection", command))).toBe(15_000);
});
