import { sourceHostname } from "@bernouy/ulvia-sources";
import { prepareSourceBundle } from "@bernouy/repository/repository/authoring/build";
import { mkdtemp, mkdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { runCli } from "../../../src/cli";
import { LocalArtifactFiles } from "@bernouy/repository/repository/filesystem";
import { writeAuthoredSourceFixture } from "../../authoredSourceFixture";

export async function batchFixture() {
    const root = await mkdtemp(join(tmpdir(), "ulvia-release-batch-"));
    const source = join(root, "source");
    const data = join(root, "data");
    const output: string[] = [];
    await mkdir(source);
    const options = { cwd: root, environment: { ULVIA_DATA_DIR: data }, log: (line: string) => output.push(line) };
    return {
        root,
        source,
        data,
        output,
        files: new LocalArtifactFiles(join(data, "repository")),
        run: (args: string[]) => runCli(args, options),
        async sourceRelease(id: string, options: { parent?: string; group?: string; version?: string } = {}) {
            const directory = join(source, options.group ?? "", id);
            const parent = options.parent
                ? (await prepareSourceBundle(join(source, options.parent), { get: async () => null })).admission
                : null;
            await writeAuthoredSourceFixture(directory, {
                ...(parent
                    ? {
                          extends: {
                              sourceId: parent.release.sourceId,
                              version: parent.release.version,
                              digest: parent.digest,
                          },
                      }
                    : {}),
                kind: "source",
                protocol: "ulvia-source/v1",
                schemaDialect: "ulvia-schema/v1",
                sourceId: `batch/${id}`,
                hostname: await sourceHostname(`batch/${id}`),
                requires: [],
                publishedAt: "2026-12-12T00:00:00Z",
                version: options.version ?? "1.0.0",
                publisherId: "batch",
                name: "Batch contract",
                capabilities: [
                    {
                        id: parent ? "child.ping" : "ping",

                        access: "public",
                        behavior: { sensitive: false, effect: "query", execution: "sync" },
                        input: { type: "object", properties: {}, required: [] },
                        output: { type: "null" },
                        errors: [],
                        bindings: [
                            {
                                id: "http",
                                transport: "http",
                                method: "GET",
                                path: parent ? "/child/ping" : "/ping",
                                response: { successStatuses: [204], contentTypes: [], errorStatuses: {} },
                            },
                        ],
                    },
                ],
            });
            return directory;
        },
        close: () => rm(root, { recursive: true, force: true }),
    };
}
