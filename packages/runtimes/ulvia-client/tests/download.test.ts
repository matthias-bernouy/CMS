import { expect, test } from "bun:test";
import { access, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { UlviaClient } from "@bernouy/ulvia-client";
import { executeCommand } from "../src/commands";

async function download(response: Response, existing = false) {
    const directory = await mkdtemp(join(tmpdir(), "ulvia-download-cleanup-"));
    const output = join(directory, "output.bin"),
        input = join(directory, "input.json");
    await writeFile(input, "{}");
    if (existing) {
        await writeFile(output, "previous file");
    }
    const client = { describe: async () => ({}), download: async () => response } as unknown as UlviaClient;
    return {
        directory,
        output,
        run: () =>
            executeCommand(client, ["download", "example/files", "read", "--input-file", input, "--output", output]),
        close: () => rm(directory, { recursive: true, force: true }),
    };
}

test("a failed response stream releases its lock and removes the partial output even when cancel rejects", async () => {
    const failure = new Error("transport failed");
    const response = new Response(
        new ReadableStream({
            start(controller) {
                controller.enqueue(new Uint8Array([1, 2, 3]));
            },
            pull(controller) {
                controller.error(failure);
            },
        }),
    );
    const f = await download(response);
    try {
        await expect(f.run()).rejects.toBe(failure);
        expect(response.body?.locked).toBe(false);
        await expect(access(f.output)).rejects.toMatchObject({ code: "ENOENT" });
    } finally {
        await f.close();
    }
});

test("failed cancellation cannot mask an output-open error or alter an existing file", async () => {
    const response = new Response(
        new ReadableStream({
            cancel() {
                throw new Error("cancel failed");
            },
        }),
    );
    const f = await download(response, true);
    try {
        await expect(f.run()).rejects.toMatchObject({ code: "EEXIST" });
        expect(response.body?.locked).toBe(false);
        expect(await readFile(f.output, "utf8")).toBe("previous file");
    } finally {
        await f.close();
    }
});

test("successful downloads keep the complete output and release the stream", async () => {
    const response = new Response("complete");
    const f = await download(response);
    try {
        expect(await f.run()).toMatchObject({ bytes: 8, path: f.output });
        expect(await readFile(f.output, "utf8")).toBe("complete");
        expect(response.body?.locked).toBe(false);
    } finally {
        await f.close();
    }
});
