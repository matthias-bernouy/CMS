import type { KekProvider } from "@bernouy/envelope-crypto";
export type SnapshotBinding = Readonly<{
    scopeId: string;
    environmentId: string;
    snapshotId: string;
    generation: number;
    imageDigest: string;
    kind: "memory" | "state" | "disk";
}>;
export type SealedSnapshotFile = Readonly<{
    version: 1;
    binding: SnapshotBinding;
    keyId: string;
    wrappedKey: string;
    iv: string;
    tag: string;
    plaintextDigest: string;
    plaintextBytes: number;
    ciphertextBytes: number;
}>;
export type SnapshotFileOptions = Readonly<{
    source: string;
    destination: string;
    binding: SnapshotBinding;
    maxBytes: number;
    keys: KekProvider;
    signal?: AbortSignal;
}>;
