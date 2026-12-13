import { expect, test } from "bun:test";
import { gzipSync } from "node:zlib";
import { piPayloadCodec } from "../../../../src/runtime/instances/composition/execution/agent/engines/piCodec";

test("Pi storage compression preserves exact bytes and accepts only the original bound envelope or its versioned encoding", async () => {
    const text = JSON.stringify({
        binding: ["instance", "owner", "conversation"],
        value: { text: "evidence é\n".repeat(500000) },
    });
    const packed = await piPayloadCodec.pack(text);
    expect(Buffer.byteLength(text)).toBeGreaterThan(4 * 1024 ** 2);
    expect(Buffer.byteLength(packed)).toBeLessThan(4 * 1024 ** 2);
    expect(await piPayloadCodec.unpack(packed)).toBe(text);
    const original = JSON.stringify({ binding: ["instance", "owner", "conversation"], value: { mandatory: true } });
    expect(await piPayloadCodec.unpack(original)).toBe(original);
    await expect(piPayloadCodec.unpack('{"value":{}}')).rejects.toThrow();
    await expect(piPayloadCodec.unpack('{"format":"ulvia-pi-payload/v2"}')).rejects.toThrow();
});

test("Pi decompression refuses dishonest size, digest, encoding, truncated data and oversized decoded state", async () => {
    const packed = JSON.parse(await piPayloadCodec.pack(JSON.stringify({ binding: [], value: "x".repeat(1024 ** 2) })));
    for (const change of [
        { decodedBytes: 1 },
        { decodedBytes: 32 * 1024 ** 2 + 1 },
        { digest: "0".repeat(64) },
        { encoding: "other" },
        { data: packed.data.slice(0, -8) },
        { data: "!!" },
        { unexpected: true },
    ]) {
        await expect(piPayloadCodec.unpack(JSON.stringify({ ...packed, ...change }))).rejects.toThrow();
    }
    const bomb = { ...packed, decodedBytes: 4, data: gzipSync(Buffer.alloc(8 * 1024 ** 2)).toString("base64") };
    await expect(piPayloadCodec.unpack(JSON.stringify(bomb))).rejects.toThrow("decompression bound exceeded");
    await expect(piPayloadCodec.pack("x".repeat(32 * 1024 ** 2 + 1))).rejects.toThrow(
        "decoded retention limit exceeded",
    );
    expect(await piPayloadCodec.unpack(JSON.stringify(packed))).toContain('"binding":[]');
});
