import { expect, test } from "bun:test";
import { join } from "node:path";
import { CollectionPublicationBuildError } from "repository/repository/core/publicationDiagnostics";
import { sourceCompilationFailure } from "repository/repository/authoring/preparations/source/diagnostics";
import { CollectionSourceValidationError } from "repository/collections/tooling/diagnostics/source";
import { compileCollectionSources } from "repository/exports/repository/authoring/build";
import { RemoteRepositoryClient } from "repository/repository/publication/client";
import { LocalCollectionRepository } from "repository/repository/filesystem/artifacts/collections";
import { FilesystemRepositorySourceStore } from "repository/repository/sources/filesystem";
import { sourceFixture } from "../../../../../../../tests/fixtures/repository/sourceBuild";
import { ownerFixture } from "../../publicationFixtures";
import { sourceSnapshot } from "../../../../../../../packages/runtimes/ulvia-provider-server/tests/stores/repository/authoring/fixture";
import { runBuild } from "repository/collections/tooling/buildFiles";

test("a remote source build preserves a digest mismatch and permits the corrected exact publication", async () => {
    const f = await sourceFixture();
    const root = join(f.root, "remote");
    const { application, credential } = await ownerFixture(root);
    const client = new RemoteRepositoryClient("https://repository.example", credential, {
        request: (url, init) => application.handle(new Request(url, init)),
    });
    try {
        const source = JSON.parse(f.sourceJson);
        source.files.find((file: { path: string }) => file.path === "translations/en/metadata.json").content =
            '{"collection.name":"Different","collection.description":"Edited"}';
        const sourceJson = JSON.stringify(source);
        const rebuilt = await compileCollectionSources(join(f.root, "different"), sourceJson, f.envelope.assets);
        const error = await client.push({ ...f.envelope, sourceJson }).catch((cause: unknown) => cause);
        expect(error).toBeInstanceOf(CollectionPublicationBuildError);
        expect(error).toMatchObject({
            publicationDiagnostic: {
                code: "build_mismatch",
                expectedDigest: f.admission.digest,
                actualDigest: rebuilt.admission.digest,
            },
            response: { status: 409, phase: "source build" },
        });
        expect(await new LocalCollectionRepository(root).listMetadata()).toHaveLength(0);
        expect(await new FilesystemRepositorySourceStore(root).get("publisher", "publisher/kit", "1.0.0")).toBeNull();
        expect(await client.push(f.envelope)).toEqual({ added: true, digest: f.admission.digest });
        expect(await client.push(f.envelope)).toEqual({ added: false, digest: f.admission.digest });
    } finally {
        await application.close();
        await f.close();
    }
});

test("source compilation reports the authored rule and keeps unexpected faults technical", async () => {
    const cause = new CollectionSourceValidationError("Missing mount(root)", "blocs/publisher--kit--card/bloc.ts");
    const failure = sourceCompilationFailure(cause, "/private/build");
    expect(failure).toMatchObject({
        cause,
        publicationDiagnostic: {
            code: "compilation_failed",
            issues: [
                {
                    code: "collection.source.invalid",
                    message: "Missing mount(root)",
                    path: "blocs/publisher--kit--card/bloc.ts",
                },
            ],
        },
    });
    for (const error of [
        new TypeError("private internal fault"),
        new Error("private compiler failure"),
        new SyntaxError("private internal syntax fault"),
    ]) {
        expect(sourceCompilationFailure(error, "/private/build")).toBeUndefined();
    }
    const fault = new AggregateError([new TypeError("private compiler fault")]);
    await expect(
        runBuild({ entrypoints: ["bloc.ts"] }, "test", async () => {
            throw fault;
        }),
    ).rejects.toBe(fault);
});

test.each(["style", "behavior", "syntax", "markup", "json", "theme", "bootstrap"])(
    "%s refusal reports the source rule without server paths",
    async (kind) => {
        const f = await sourceFixture();
        try {
            const snapshot = JSON.parse(sourceSnapshot("1.0.0", "publisher"));
            const directory = "blocs/publisher--sample--panel";
            if (kind === "style") {
                snapshot.files.find((file: { path: string }) => file.path.endsWith("style.css")).content =
                    ":root { display: block; }";
            } else if (kind === "markup") {
                snapshot.files.find((file: { path: string }) => file.path.endsWith("markup.html")).content =
                    "<script>void 0</script>";
            } else if (kind === "json") {
                snapshot.files.find((file: { path: string }) => file.path === "translations/en/base.json").content =
                    "{ invalid";
            } else if (kind === "theme") {
                snapshot.files.push({ path: "theme/definition.json", content: "null" });
            } else if (kind === "bootstrap") {
                snapshot.files.push({ path: "bootstrap.json", content: "{ invalid" });
            } else {
                snapshot.files.push({
                    path: `${directory}/bloc.ts`,
                    content: kind === "syntax" ? "export function mount( {" : "export const value = 1;",
                });
            }
            const failure = await compileCollectionSources(join(f.root, "invalid"), JSON.stringify(snapshot), []).catch(
                (cause: unknown) => cause,
            );
            expect(failure).toBeInstanceOf(CollectionPublicationBuildError);
            expect(failure).toMatchObject({
                publicationDiagnostic: {
                    code: kind === "markup" ? "validation_failed" : "compilation_failed",
                    issues: [
                        expect.objectContaining(
                            kind === "markup"
                                ? { attribute: expect.stringContaining("markup") }
                                : {
                                      path:
                                          kind === "json"
                                              ? "translations/en/base.json"
                                              : kind === "theme"
                                                ? "theme/definition.json"
                                                : kind === "bootstrap"
                                                  ? "bootstrap.json"
                                                  : `${directory}/${kind === "style" ? "style.css" : "bloc.ts"}`,
                                      message: expect.stringContaining(
                                          kind === "style"
                                              ? "CSS"
                                              : kind === "syntax"
                                                ? "syntax"
                                                : kind === "json"
                                                  ? "Invalid JSON"
                                                  : kind === "theme"
                                                    ? "Theme definition"
                                                    : kind === "bootstrap"
                                                      ? "JSON"
                                                      : "mount(root)",
                                      ),
                                  },
                        ),
                    ],
                },
            });
            expect(JSON.stringify(failure)).not.toContain(f.root);
        } finally {
            await f.close();
        }
    },
);
