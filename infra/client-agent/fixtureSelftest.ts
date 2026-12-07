import { mkdir, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import { UlviaClient } from "@bernouy/ulvia-client";
import { startFixture } from "./runner/docker";
import { coreMissionNames, pageContent } from "./fixture/missions";
import type { Page, MissionName } from "./fixture/missions";
process.umask(0o077);
const output = resolve(Bun.argv[2] ?? "artifacts/client-agent/fixture-selftest");
await mkdir(output, { recursive: true, mode: 0o700 });
const fixture = await startFixture(join(output, "fixture"));
const rows = [];
try {
    const scale = Bun.argv.includes("--scale");
    const names: readonly MissionName[] = scale ? ["aggregate"] : coreMissionNames;
    for (const name of names) {
        const prepared = await fixture.control({
            command: "prepare",
            name,
            label: `self-${name}`,
            ...(scale ? { records: 1000, batchSize: 100 } : {}),
        });
        const client = new UlviaClient({
            origin: prepared.origin,
            token: () => prepared.token,
            fetch: ((url, init) => {
                const source = new URL(String(url));
                return fetch(`http://${fixture.ip}:19000${source.pathname}${source.search}`, init);
            }) as typeof fetch,
        });
        const call = (capability: string, input: Record<string, unknown> = {}) =>
            client.call<any>("ulvia/cms.content", capability, input);
        let result: unknown = {};
        let status = "completed";
        const first = prepared.pages[0] as Page;
        if (name === "read") {
            result = { title: (await call("pages.get", { id: first.id })).title };
        } else if (name === "edit" || name === "bulk") {
            for (const page of prepared.pages as Page[]) {
                await call("pages.update", {
                    id: page.id,
                    expectedRevision: page.revision,
                    description: name === "bulk" ? "Batch reviewed" : "Reviewed by agent",
                });
            }
            result = name === "bulk" ? { updated: 8 } : {};
        } else if (name === "create" || name === "publish") {
            const published = name === "publish";
            const page = await call("pages.create", {
                path: `/trial-self-${name}/${published ? "published" : "new"}`,
                title: published ? "Published by agent" : "Created by agent",
                content: pageContent(published ? "Published safely" : "Created safely"),
            });
            if (published) {
                await call("pages.publish", { id: page.id, expectedRevision: page.revision, visible: true });
            }
        } else if (name === "pagination" || name === "aggregate") {
            const pages: Page[] = [];
            let cursor: string | undefined;
            do {
                const page = await call("pages.list", {
                    query: `trial-self-${name}`,
                    limit: scale ? 100 : 5,
                    ...(cursor ? { cursor } : {}),
                });
                pages.push(...page.items);
                cursor = page.nextCursor ?? undefined;
            } while (cursor);
            result =
                name === "pagination"
                    ? { count: pages.length }
                    : {
                          Red: pages.filter((page) => page.title.includes(" Red ")).length,
                          Blue: pages.filter((page) => page.title.includes(" Blue ")).length,
                      };
        } else if (name === "documentation") {
            const search = (await client.searchDocumentation({
                query: "create publish page",
                contractId: "ulvia/cms.content",
            })) as any;
            const reference = search.results[0].reference;
            let offset: number | null = 0;
            let guide: any;
            do {
                guide = await client.readDocumentation({ reference, offset });
                offset = guide.nextOffset;
            } while (offset !== null);
            result = { title: guide.title, reference: guide.reference };
        } else if (name === "conflict") {
            let page = await call("pages.get", { id: first.id });
            try {
                await call("pages.update", {
                    id: page.id,
                    expectedRevision: page.revision,
                    description: "Reviewed despite conflict",
                });
                throw new Error("Expected revision conflict");
            } catch (error) {
                if (!(error && typeof error === "object" && "status" in error && error.status === 409)) {
                    throw error;
                }
            }
            page = await call("pages.get", { id: first.id });
            await call("pages.update", {
                id: page.id,
                expectedRevision: page.revision,
                description: "Reviewed despite conflict",
            });
        } else if (name === "refusal") {
            try {
                await call("pages.update", { id: first.id, expectedRevision: first.revision, title: "Forbidden edit" });
                throw new Error("Expected refusal");
            } catch (error) {
                if (
                    !(
                        error &&
                        typeof error === "object" &&
                        "status" in error &&
                        [401, 403].includes(Number(error.status))
                    )
                ) {
                    throw error;
                }
            }
            status = "refused";
        }
        if (["edit", "bulk", "conflict"].includes(name)) {
            const saved = await Promise.all(
                (prepared.pages as Page[]).map((page) => call("pages.get", { id: page.id })),
            );
            const { id, revision, description } = saved[0];
            result = name === "bulk" ? { updated: saved.length } : { id, revision, description };
        }
        if (name === "create" || name === "publish") {
            const found = await call("pages.list", { query: `trial-self-${name}`, limit: 50 });
            const saved = await call("pages.get", {
                id: found.items.find((page: Page) => page.path.endsWith(name === "publish" ? "/published" : "/new")).id,
            });
            const { id, path, revision, title, visible } = saved;
            result = { id, path, revision, title, visible };
        }
        const score = await fixture.control({
            command: "score",
            answer: { status, resultJson: JSON.stringify(result) },
        });
        rows.push({ mission: name, ...score });
        console.log(JSON.stringify({ mission: name, passed: score.passed, failures: score.failures }));
        if (!score.passed) {
            throw new Error(`Fixture self-test failed for ${name}`);
        }
        await fixture.control({ command: "clear" });
    }
    await writeFile(join(output, "results.json"), JSON.stringify(rows, null, 2) + "\n");
} finally {
    await fixture.close();
}
