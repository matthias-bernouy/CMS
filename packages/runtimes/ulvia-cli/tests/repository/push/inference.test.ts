import { expect, test } from "bun:test";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { LocalCollectionRepository } from "@bernouy/repository/repository/filesystem";
import { pushFixture } from "./fixtures";

test("push infers a Source kind and uses the saved login connection", async () => {
    const f = await pushFixture();
    try {
        const directory = await f.sourceRelease("push.example");
        await f.run(["release", directory]);
        await f.run(["push", "ulvia/push.example@1.0.0"]);
        expect(await f.remoteFiles.list("sources")).toHaveLength(1);
        expect(f.output.at(-1)).toStartWith("+ source ulvia/push.example@1.0.0");
        await f.run(["push", "ulvia/push.example@1.0.0"]);
        expect(f.output.at(-1)).toStartWith("= source");
        await expect(f.run(["push", "ulvia/missing@1.0.0"])).rejects.toThrow("Local release not found");
    } finally {
        await f.close();
    }
});

test("a Source/collection coordinate collision requires an explicit native kind", async () => {
    const f = await pushFixture();
    try {
        const id = "same-release";
        await f.run(["release", await f.sourceRelease(id)]);
        const directory = join(f.root, "collections", id);
        await mkdir(join(directory, "translations/en"), { recursive: true });
        await writeFile(
            join(directory, "definition.json"),
            JSON.stringify({
                kind: "collection",
                protocol: "ulvia-collection/v1",
                schemaDialect: "ulvia-schema/v1",
                publisherId: "ulvia",
                collectionId: `ulvia/${id}`,
                version: "1.0.0",
                name: "name",
                locale: "en",
            }),
        );
        await writeFile(join(directory, "translations/en/base.json"), JSON.stringify({ name: "Collision collection" }));
        await f.run(["release", directory]);
        await expect(f.run(["push", `ulvia/${id}@1.0.0`])).rejects.toThrow("Ambiguous local release");
        expect(await f.remoteFiles.list("sources")).toEqual([]);
        await f.run(["push", "source", `ulvia/${id}@1.0.0`]);
        await f.run(["push", "collection", `ulvia/${id}@1.0.0`]);
        expect(await f.remoteFiles.list("sources")).toHaveLength(1);
        expect(await new LocalCollectionRepository(f.remote).list()).toHaveLength(1);
        for (const kind of ["contract", "provider", "provider-manifest"]) {
            await expect(f.run(["push", kind, `ulvia/${id}@1.0.0`])).rejects.toThrow("Repository kind must be");
        }
    } finally {
        await f.close();
    }
});

test("push diagnostics explain login selection and reject malformed flags without uploading", async () => {
    const f = await pushFixture();
    try {
        await f.run(["repository", "logout"]);
        await expect(f.run(["push", "ulvia/example@1.0.0"])).rejects.toThrow("repository login");
        await expect(f.run(["push", "all", "--reason", "invalid"])).rejects.toThrow("Usage");
        await expect(
            f.run(["push", "all", "--repository", f.server.url.origin, "--repository", f.server.url.origin]),
        ).rejects.toThrow("Usage");
        await expect(f.run(["push", "all", "--unknown"])).rejects.toThrow("Usage");
    } finally {
        await f.close();
    }
});
