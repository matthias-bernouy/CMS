import { expect, spyOn, test } from "bun:test";
import {
    LocalContractReleases,
    LocalArtifactFiles,
    LocalCollectionRepository,
} from "@bernouy/repository/repository/filesystem";
import { LocalSourceReleases } from "@bernouy/repository/sources";
import { inspectSourceRelease } from "@bernouy/ulvia-sources";
import { canonicalizeIJson } from "@bernouy/ulvia-sources/language/protocol";
import { sourceFixture } from "../../../../../platform/sources/tests/fixture";
import { allLocalCoordinates } from "../../../src/commands/remote/plan";
import { PushByteBudget } from "../../../src/commands/remote/push/budget";
import { cp } from "node:fs/promises";
import { join } from "node:path";
import { prepareReleasePublication } from "../../../src/exports/publication";
import { pushFixture } from "./fixtures";

test("Source batch preflight reserves all declared bytes before reading the next bundle", async () => {
    const f = await pushFixture();
    let reads: ReturnType<typeof spyOn> | undefined;
    try {
        const bytes = new Blob([new Uint8Array(8 * 1024 * 1024)]);
        const digest = `sha256:${new Bun.CryptoHasher("sha256").update(await bytes.arrayBuffer()).digest("hex")}`;
        const assets = Array.from({ length: 8 }, (_, index) => ({
            id: `sample${index}.bin`,
            byteLength: bytes.size,
            digest,
            mediaType: "application/octet-stream",
        }));
        const files = new LocalArtifactFiles(f.root);
        for (let index = 0; index < 10; index++) {
            const input = await sourceFixture(`example/source${index}`);
            const source = await inspectSourceRelease(
                {
                    ...input,
                    fixtureAssets: assets,
                    capabilities: input.capabilities.map((cap) => ({
                        ...cap,
                        output: { type: "binary", maxBytes: bytes.size },
                        mocks: assets.map(({ id }) => ({
                            id,
                            input: {},
                            outcome: { kind: "success", output: { assetId: id } },
                        })),
                        bindings: cap.bindings.map((binding) => ({
                            ...binding,
                            response: { ...binding.response, contentTypes: ["application/octet-stream"] },
                        })),
                    })),
                },
                { get: async () => null },
            );
            await files.store(
                "sources",
                source.publisherId,
                source.sourceId,
                source.version,
                canonicalizeIJson(source),
            );
        }
        reads = spyOn(LocalSourceReleases.prototype, "readAsset").mockResolvedValue(bytes);
        await expect(allLocalCoordinates(f.root, new LocalCollectionRepository(f.root))).rejects.toThrow("512 MiB");
        expect(reads.mock.calls.length).toBe(56);
        expect(await f.remoteFiles.list("sources")).toHaveLength(0);
    } finally {
        reads?.mockRestore();
        await f.close();
    }
}, 20_000);

test("publication budget includes retained source snapshots as well as assets", () => {
    const budget = new PushByteBudget();
    budget.reserve("{}", [{ byteLength: 512 * 1024 * 1024 - 4 }], "{}");
    expect(() => budget.reserve("{}", [])).toThrow("512 MiB");
});

test("native batch preflight never reconstructs archived catalogues", async () => {
    const f = await pushFixture();
    let reads: ReturnType<typeof spyOn> | undefined;
    try {
        for (const id of ["first.example", "second.example", "third.example", "fourth.example"]) {
            await f.sourceRelease(id);
        }
        await f.run(["release", f.source, "--recursive"]);
        const catalogue = spyOn(LocalContractReleases.prototype, "catalogue");
        reads = catalogue;
        let preflightReads = 0;
        const log = f.options.log;
        f.options.log = (message) => {
            if (message.startsWith("Publishing ")) {
                preflightReads = catalogue.mock.calls.length;
            }
            log(message);
        };
        await f.run(["push", "all"]);
        expect(preflightReads).toBe(0);
        expect(await f.remoteFiles.list("sources")).toHaveLength(4);
        expect(f.output.at(-1)).toBe("Published 4 local releases.");
    } finally {
        reads?.mockRestore();
        await f.close();
    }
});

test("distribution publication uses only its snapshot and rechecks a revoked saved connection", async () => {
    const f = await pushFixture();
    try {
        await f.sourceRelease("built.example");
        await f.run(["release", f.source, "--recursive"]);
        const snapshot = join(f.root, "build-repository");
        await cp(join(f.data, "repository"), snapshot, { recursive: true });
        await f.sourceRelease("unrelated.example");
        await f.run(["release", f.source, "--recursive"]);
        const publication = await prepareReleasePublication(snapshot, f.options.environment);
        expect(publication.coordinates.map(({ id }) => id)).toEqual(["ulvia/built.example"]);
        await publication.publish(() => undefined);
        expect(await f.remoteFiles.list("sources")).toHaveLength(1);
        const revoked = await prepareReleasePublication(snapshot, f.options.environment);
        await f.run(["repository", "logout"]);
        await expect(revoked.publish(() => undefined)).rejects.toThrow("Repository connection changed");
        expect(await f.remoteFiles.list("sources")).toHaveLength(1);
    } finally {
        await f.close();
    }
});
