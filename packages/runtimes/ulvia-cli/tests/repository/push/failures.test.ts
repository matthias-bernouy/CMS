import { join, resolve } from "node:path";
import { LocalArtifactFiles } from "@bernouy/repository/repository/filesystem";
import { writeAuthoredSourceFixture } from "../../authoredSourceFixture";
import { expect, test } from "bun:test";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { pushFixture } from "./fixtures";

test("push all validates every namespace credential before the first upload", async () => {
    const f = await pushFixture();
    try {
        await f.sourceRelease("a.owned");
        await f.sourceRelease("z.foreign", { publisher: "foreign" });
        await f.run(["release", f.source, "--recursive"]);
        const other = await f.application.account("foreign-owner");
        await f.application.namespaces.claim(other.accountId, "foreign");
        await expect(f.run(["push", "all"])).rejects.toThrow();
        expect(await f.remoteFiles.list("sources")).toEqual([]);
    } finally {
        await f.close();
    }
});

test("push all rejects an empty local cache", async () => {
    const f = await pushFixture();
    try {
        await expect(f.run(["push", "all"])).rejects.toThrow("No non-yanked local releases");
    } finally {
        await f.close();
    }
});

test("a partially failed push all can be resumed by repeating the same command", async () => {
    const f = await pushFixture();
    let creates = 0;
    let reject = true;
    const proxy = Bun.serve({
        hostname: "127.0.0.1",
        port: 0,
        async fetch(request) {
            const url = new URL(request.url);
            if (
                request.method === "POST" &&
                url.pathname === "/.cms/call/ulvia/repository/v1/uploads" &&
                ++creates === 2 &&
                reject
            ) {
                return Response.json({ error: { message: "Simulated upload refusal" } }, { status: 503 });
            }
            return fetch(new Request(new URL(url.pathname + url.search, f.server.url), request));
        },
    });
    try {
        await f.sourceRelease("first.example");
        await f.sourceRelease("second.example");
        await f.run(["release", f.source, "--recursive"]);
        await f.run(["repository", "login", proxy.url.origin]);
        await expect(f.run(["push", "all", "--repository", proxy.url.origin])).rejects.toThrow("1/2 completed");
        expect(await f.remoteFiles.list("sources")).toHaveLength(1);
        reject = false;
        f.output.length = 0;
        await f.run(["push", "all", "--repository", proxy.url.origin]);
        expect(await f.remoteFiles.list("sources")).toHaveLength(2);
        expect(f.output[1]).toStartWith("= source");
        expect(f.output[2]).toStartWith("+ source");
    } finally {
        proxy.stop(true);
        await f.close();
    }
});

test("corrupt fixture assets stop push all before any earlier valid release is uploaded", async () => {
    const f = await pushFixture();
    try {
        await f.sourceRelease("first.example", { version: "0.0.1" });
        const fixtures = resolve(import.meta.dir, "../../../../../platform/sources/fixtures/language/protocol-v1");
        const directory = join(f.source, "communication.receipt");
        await writeAuthoredSourceFixture(directory, await readFile(join(fixtures, "mock.contract.json")));
        await mkdir(join(directory, "fixtures"));
        await writeFile(
            join(directory, "fixtures/receipt.svg"),
            await readFile(join(fixtures, "mock-assets/receipt.svg")),
        );
        await f.run(["release", f.source, "--recursive"]);
        const files = new LocalArtifactFiles(join(f.data, "repository"));
        const bytes = await files.get("sources", "ulvia", "ulvia/communication.receipt", "0.1.0");
        await Bun.write(files.fixtureBlob(bytes!.toString("utf8"), "receipt.svg", "sources"), "tampered");
        await expect(f.run(["push", "all"])).rejects.toThrow("Source asset");
        expect(await f.remoteFiles.list("sources")).toEqual([]);
    } finally {
        await f.close();
    }
});
