import { sourceHostname } from "@bernouy/ulvia-sources";
import { prepareSourceBundle } from "@bernouy/repository/repository/authoring/build";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { accountFixture } from "../accounts/fixture";
import { writeAuthoredSourceFixture } from "../../authoredSourceFixture";
import { LocalArtifactFiles } from "@bernouy/repository/repository/filesystem";

export async function pushFixture() {
    const f = await accountFixture();
    await f.run(["repository", "login", f.server.url.origin]);
    await f.run(["namespace", "claim", "ulvia"]);
    const source = join(f.root, "source");
    await mkdir(source);
    return {
        ...f,
        source,
        remoteFiles: new LocalArtifactFiles(f.remote),
        async sourceRelease(
            id: string,
            options: { parent?: string; publisher?: string; version?: string; events?: boolean; group?: string } = {},
        ) {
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
                sourceId: `${options.publisher ?? "ulvia"}/${id}`,
                hostname: await sourceHostname(`${options.publisher ?? "ulvia"}/${id}`),
                requires: [],
                publishedAt: "2026-12-12T00:00:00Z",
                version: options.version ?? "1.0.0",
                publisherId: options.publisher ?? "ulvia",
                name: "Push contract",
                ...(options.events
                    ? {
                          events: [
                              {
                                  id: "example.created",
                                  sensitive: false,
                                  schema: { type: "object", properties: {}, required: [] },
                              },
                          ],
                      }
                    : {}),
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
    };
}
