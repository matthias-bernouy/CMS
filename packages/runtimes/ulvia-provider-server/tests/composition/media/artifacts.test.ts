import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { workspaceArtifacts } from "../../../src/runtime/instances/composition/execution/agent/media/artifacts";
import { AgentBinaryTransfers } from "../../../src/runtime/instances/composition/execution/agent/media/transfers";
const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=",
    "base64",
);
const descriptor = {
    path: "/workspace/screenshot.png",
    label: "Untrusted reference caption",
    contentType: "image/png",
};
function fixture() {
    const transfers = new AgentBinaryTransfers();
    const attachments: { bytes: Buffer; type: string; label: string }[] = [];
    const events: unknown[] = [];
    const artifact = workspaceArtifacts({
        transfers,
        images: {
            async attach(stream, type, label) {
                attachments.push({ bytes: Buffer.from(await new Response(stream).arrayBuffer()), type, label });
                return { id: "model-image" };
            },
        },
        event: async (type, text) => {
            events.push({ type, value: JSON.parse(text) });
        },
        capture: async (kind, value) => {
            events.push({ kind, value });
        },
    });
    return { transfers, attachments, artifact, events };
}
async function begin(f: ReturnType<typeof fixture>, bytes: Buffer) {
    const digest = `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
    const transfer = (await f.artifact([
        descriptor,
        { action: "begin", contentType: "image/png", size: bytes.length, digest },
    ])) as { id: string };
    await f.artifact([descriptor, { action: "write", id: transfer.id, offset: 0, base64: bytes.toString("base64") }]);
    return transfer;
}
test("workspace PNGs retain exact bytes and explicitly unverified provenance without Browser", async () => {
    const f = fixture();
    try {
        const transfer = await begin(f, png);
        const receipt = (await f.artifact([descriptor, { action: "commit", id: transfer.id }])) as {
            sourceVerified: boolean;
            sizeBytes: number;
        };
        expect(receipt.sourceVerified).toBe(false);
        expect(receipt.sizeBytes).toBe(png.length);
        expect(f.attachments).toHaveLength(1);
        expect(f.attachments[0]!.bytes).toEqual(png);
        expect(JSON.parse(f.attachments[0]!.label)).toMatchObject({
            kind: "workspace-file",
            sourceVerified: false,
            path: descriptor.path,
        });
        expect(f.events).toHaveLength(2);
        expect(f.transfers.usage().reservedBytes).toBe(0);
    } finally {
        f.transfers.close();
    }
});
test("foreign descriptors, invalid paths and retired run handles cannot attach an artifact", async () => {
    const f = fixture();
    try {
        const transfer = await begin(f, png);
        await expect(
            f.artifact([
                { ...descriptor, label: "foreign binding" },
                { action: "commit", id: transfer.id },
            ]),
        ).rejects.toThrow("foreign");
        await expect(
            f.artifact([
                { ...descriptor, path: "/workspace/../etc/passwd" },
                { action: "release", id: transfer.id },
            ]),
        ).rejects.toThrow("descriptor");
        f.transfers.close();
        await expect(f.artifact([descriptor, { action: "commit", id: transfer.id }])).rejects.toThrow("released");
        expect(f.attachments).toHaveLength(0);
        expect(f.events).toHaveLength(0);
    } finally {
        f.transfers.close();
    }
});
test("invalid PNG headers refuse before image attachment and release transfer memory", async () => {
    const f = fixture();
    try {
        const transfer = await begin(f, Buffer.from("not a PNG"));
        await expect(f.artifact([descriptor, { action: "commit", id: transfer.id }])).rejects.toThrow("PNG");
        expect(f.attachments).toHaveLength(0);
        expect(f.transfers.usage().reservedBytes).toBe(0);
    } finally {
        f.transfers.close();
    }
});
