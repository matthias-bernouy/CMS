import { expect, test } from "bun:test";
import { authorityFixture } from "../workspaces/authority.fixture";
import { agentImages } from "../../../src/runtime/instances/composition/execution/agent/media/images";
test("re-reading PNG bytes updates their observed caption and recency without duplicating media", async () => {
    const f = authorityFixture(),
        uploads: string[] = [],
        deleted: string[] = [];
    f.gateway.invoker.invoke = async (input) => {
        (input.capabilityId === "media.upload" ? uploads : deleted).push(String(input.input.mediaId));
        return { kind: "success", output: {} };
    };
    const images = agentImages({
        gateway: f.gateway,
        actor: async () => ({
            kind: "source",
            source: { sourceId: "ulvia/agents", version: "1.0.0", digest: "sha256:" + "a".repeat(64) },
            installationId: "source",
            credentialFingerprint: "test",
        }),
        current: async () => {},
        signal: AbortSignal.timeout(1000),
        event: async () => {},
    });
    const attach = (byte: number, label: string) =>
        images.attach(new Blob([new Uint8Array([byte])]).stream(), "image/png", label);
    try {
        const first = await attach(1, "reference"),
            second = await attach(2, "other");
        await attach(3, "third");
        await attach(4, "fourth");
        const repeated = await attach(1, "same pixels, current CMS Page revision 7");
        expect(repeated.id).toBe(first.id);
        expect(images.references().at(-1)?.label).toContain("revision 7");
        await attach(5, "fifth");
        expect(uploads).toHaveLength(5);
        expect(deleted).toEqual([second.id]);
        expect(images.references()).toHaveLength(4);
    } finally {
        await images.close();
    }
    expect(deleted).toHaveLength(5);
});
