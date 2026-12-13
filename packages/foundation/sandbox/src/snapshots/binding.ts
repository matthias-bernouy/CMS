import type { SnapshotBinding, SealedSnapshotFile } from "../interfaces/SnapshotFile";
export function bindingBytes(binding: SnapshotBinding): Buffer {
    if (
        !binding ||
        Object.keys(binding).length !== 6 ||
        typeof binding.scopeId !== "string" ||
        !binding.scopeId ||
        binding.scopeId.length > 512 ||
        typeof binding.environmentId !== "string" ||
        !binding.environmentId ||
        binding.environmentId.length > 200 ||
        typeof binding.snapshotId !== "string" ||
        !binding.snapshotId ||
        binding.snapshotId.length > 200 ||
        !Number.isSafeInteger(binding.generation) ||
        binding.generation < 1 ||
        !/^sha256:[a-f0-9]{64}$/u.test(binding.imageDigest) ||
        !["memory", "state", "disk"].includes(binding.kind)
    ) {
        throw new Error("Invalid snapshot binding");
    }
    return Buffer.from(
        JSON.stringify({
            protocol: "isolated-snapshot-file/v1",
            scopeId: binding.scopeId,
            environmentId: binding.environmentId,
            snapshotId: binding.snapshotId,
            generation: binding.generation,
            imageDigest: binding.imageDigest,
            kind: binding.kind,
        }),
    );
}
export function validateManifest(manifest: SealedSnapshotFile, binding: SnapshotBinding, maxBytes: number): void {
    if (
        !manifest ||
        Object.keys(manifest).length !== 9 ||
        manifest.version !== 1 ||
        !bindingBytes(manifest.binding).equals(bindingBytes(binding))
    ) {
        throw new Error("Snapshot binding mismatch");
    }
    if (
        typeof manifest.keyId !== "string" ||
        !manifest.keyId ||
        manifest.keyId.length > 512 ||
        typeof manifest.wrappedKey !== "string" ||
        !manifest.wrappedKey ||
        manifest.wrappedKey.length > 16384 ||
        !/^[a-f0-9]{64}$/u.test(manifest.plaintextDigest) ||
        !Number.isSafeInteger(manifest.plaintextBytes) ||
        manifest.plaintextBytes < 0 ||
        manifest.plaintextBytes > maxBytes ||
        manifest.ciphertextBytes !== manifest.plaintextBytes ||
        !/^[A-Za-z0-9+/]{16}$/u.test(manifest.iv) ||
        !/^[A-Za-z0-9+/]{22}==$/u.test(manifest.tag) ||
        Buffer.from(manifest.iv, "base64").toString("base64") !== manifest.iv ||
        Buffer.from(manifest.tag, "base64").toString("base64") !== manifest.tag
    ) {
        throw new Error("Invalid sealed snapshot metadata");
    }
}
