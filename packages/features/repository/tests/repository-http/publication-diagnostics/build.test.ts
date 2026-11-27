import { expect, test } from "bun:test";
import { RepositoryConnection } from "repository/repository/publication/transport/connection";
import { CollectionPublicationBuildError } from "repository/repository/core/publicationDiagnostics";

test("declared build diagnostics cross the HTTP boundary without trusting the top-level remote message", async () => {
    const connection = new RepositoryConnection("https://repository.example");
    const publicationDiagnostic = {
        code: "compilation_failed",
        issues: [
            {
                code: "collection.behavior.invalid",
                message: "Behavior must export mount(root).",
                path: "blocs/publisher--kit--card/bloc.ts",
            },
        ],
    };
    const error = await connection
        .readJson(
            Response.json(
                {
                    error: {
                        code: "REJECTED",
                        output: { message: "private raw error", publicationDiagnostic },
                    },
                },
                { status: 409 },
            ),
            undefined,
            "source build",
        )
        .catch((cause: unknown) => cause);
    expect(error).toBeInstanceOf(CollectionPublicationBuildError);
    expect(error).toMatchObject({ publicationDiagnostic, response: { phase: "source build", status: 409 } });
    expect((error as Error).message).toContain("mount(root)");
    expect((error as Error).message).not.toContain("private");
});

test("malformed build diagnostics cannot expose paths or replace a technical HTTP failure", async () => {
    const connection = new RepositoryConnection("https://repository.example");
    for (const publicationDiagnostic of [
        { code: "unknown", issues: [] },
        { code: "build_mismatch", expectedDigest: "x".repeat(71), actualDigest: "x".repeat(71) },
        { code: "build_mismatch" },
        { code: "compilation_failed", issues: [{ code: "invalid", message: "private", path: "../secrets" }] },
        { code: "compilation_failed", issues: [{ code: "invalid", message: "private", path: "/private/server" }] },
        { code: "compilation_failed", issues: [{ code: "invalid", message: "private\nstack" }] },
        {
            code: "compilation_failed",
            issues: Array.from({ length: 4 }, () => ({ code: "invalid", message: "private" })),
        },
    ]) {
        const error = await connection
            .readJson(
                Response.json(
                    {
                        error: {
                            code: "REJECTED",
                            output: { publicationDiagnostic },
                        },
                    },
                    { status: 409 },
                ),
            )
            .catch((cause: unknown) => cause);
        expect(error).not.toBeInstanceOf(CollectionPublicationBuildError);
        expect((error as Error).message).not.toContain("private");
        expect((error as Error).message).toContain("no recognized publication reason");
    }
    const error = await connection
        .readJson(
            Response.json(
                {
                    error: {
                        code: "REJECTED",
                        output: {
                            publicationDiagnostic: { code: "compilation_failed" },
                        },
                    },
                },
                { status: 503 },
            ),
        )
        .catch((cause: unknown) => cause);
    expect(error).not.toBeInstanceOf(CollectionPublicationBuildError);
});

test("multibyte diagnostics preserve their issues within the existing 4096-byte HTTP error budget", async () => {
    const source = new CollectionPublicationBuildError({
        code: "compilation_failed",
        issues: [
            { code: "collection.source.invalid", message: "界".repeat(450) },
            { code: "collection.source.invalid", message: "界".repeat(430) },
        ],
    });
    const body = JSON.stringify({
        error: {
            code: "REJECTED",
            retryable: false,
            output: {
                message: source.message,
                publicationDiagnostic: source.publicationDiagnostic,
            },
        },
    });
    expect(new TextEncoder().encode(body).byteLength).toBeLessThanOrEqual(4096);
    const error = await new RepositoryConnection("https://repository.example")
        .readJson(new Response(body, { status: 409, headers: { "content-type": "application/json" } }))
        .catch((cause: unknown) => cause);
    expect(error).toMatchObject({ publicationDiagnostic: source.publicationDiagnostic });
});
