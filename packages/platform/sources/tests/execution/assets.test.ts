import { expect, test } from "bun:test";
import { admitSourceRelease, inspectSourceRelease, SOURCE_FIXTURE_LIMITS } from "@bernouy/ulvia-sources";
import { sourceFixture, emptyReader } from "../fixture";
async function binarySource(
    fixtures: readonly { id: string; byteLength: number; digest: string; mediaType: string }[],
) {
    const source = await sourceFixture();
    return {
        ...source,
        fixtureAssets: fixtures,
        capabilities: source.capabilities.map((cap) => ({
            ...cap,
            output: { type: "binary", maxBytes: 1024 * 1024 * 1024 },
            mocks: fixtures.map(({ id }) => ({ id, input: {}, outcome: { kind: "success", output: { assetId: id } } })),
            bindings: cap.bindings.map((binding) => ({
                ...binding,
                response: { ...binding.response, contentTypes: ["application/octet-stream"] },
            })),
        })),
    };
}

test("Source fixture metadata refuses oversized examples without narrowing streamed business binaries", async () => {
    const source = await sourceFixture();
    const fixture = {
        id: "sample.bin",
        mediaType: "application/octet-stream",
        byteLength: SOURCE_FIXTURE_LIMITS.assetBytes + 1,
        digest: `sha256:${"a".repeat(64)}`,
    };
    await expect(inspectSourceRelease(await binarySource([fixture]), emptyReader)).rejects.toThrow("8 MiB");
    await expect(
        inspectSourceRelease(
            await binarySource(
                Array.from({ length: 9 }, (_, index) => ({
                    ...fixture,
                    id: `sample${index}.bin`,
                    byteLength: SOURCE_FIXTURE_LIMITS.assetBytes,
                })),
            ),
            emptyReader,
        ),
    ).rejects.toThrow("64 MiB");
    const large = 1024 * 1024 * 1024;
    const description = await inspectSourceRelease(
        {
            ...source,
            capabilities: source.capabilities.map((cap) => ({
                ...cap,
                output: { type: "binary", maxBytes: large },
                bindings: cap.bindings.map((binding) => ({
                    ...binding,
                    response: { ...binding.response, contentTypes: ["application/octet-stream"] },
                })),
            })),
        },
        emptyReader,
    );
    expect(description.capabilities[0]?.output).toEqual({ type: "binary", maxBytes: large });
});

test("Source admission captures mutable fixture bytes before its first await", async () => {
    const payload = new Uint8Array([1, 2]);
    const digest = `sha256:${new Bun.CryptoHasher("sha256").update(payload).digest("hex")}`;
    const source = await binarySource([
        { id: "sample.bin", mediaType: "application/octet-stream", byteLength: payload.byteLength, digest },
    ]);
    const pending = admitSourceRelease(source, emptyReader, [{ id: "sample.bin", bytes: payload }]);
    payload.fill(9);
    const admitted = await pending;
    expect(new Uint8Array(await admitted.fixtureAssets![0]!.bytes.arrayBuffer())).toEqual(new Uint8Array([1, 2]));
});
