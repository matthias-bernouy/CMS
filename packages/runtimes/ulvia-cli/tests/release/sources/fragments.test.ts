import { expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { admitSourceRelease, sourceHostname } from "@bernouy/ulvia-sources";
import { LocalSourceReleases } from "@bernouy/repository/sources";
import { runCli } from "../../../src/cli";
import { compileSourceFragments } from "@bernouy/repository/repository/authoring/build";

test("recursive Source fragments are path-independent and attach separate mocks", async () => {
    const root = await mkdtemp(join(tmpdir(), "ulvia-source-sources-"));
    try {
        const left = join(root, "left");
        const right = join(root, "right");
        await createSourceDirectory(left, ["group-a/alpha.json", "group-b/zeta.json"]);
        await createSourceDirectory(right, ["deep/nested/zeta.json", "another/deep/alpha.json"]);
        const leftAdmission = await admitSourceRelease(JSON.parse(await compileSourceFragments(left)), {
            get: async () => null,
        });
        const rightAdmission = await admitSourceRelease(JSON.parse(await compileSourceFragments(right)), {
            get: async () => null,
        });

        expect(rightAdmission.digest).toBe(leftAdmission.digest);
        expect(leftAdmission.release.capabilities.map(({ id }) => id)).toEqual(["alpha", "zeta"]);
        expect(leftAdmission.release.capabilities[0]!.mocks?.map(({ id }) => id)).toEqual(["success"]);
    } finally {
        await rm(root, { recursive: true, force: true });
    }
});

test("recursive Source fragments reject duplicate IDs and unknown mock owners", async () => {
    const root = await mkdtemp(join(tmpdir(), "ulvia-source-invalid-"));
    try {
        await createSourceDirectory(root, ["one/alpha.json", "two/zeta.json"]);
        await writeJson(join(root, "capabilities", "two", "duplicate.json"), capability("alpha"));
        await expect(compileSourceFragments(root)).rejects.toThrow('Capability "alpha" is declared by both');

        await rm(join(root, "capabilities", "two", "duplicate.json"));
        await writeJson(join(root, "mocks", "missing", "success.json"), {
            capabilityId: "missing",
            ...mock("success"),
        });
        await expect(compileSourceFragments(root)).rejects.toThrow('references unknown capability "missing"');
    } finally {
        await rm(root, { recursive: true, force: true });
    }
});

test("the fragment assembler refuses complete definitions", async () => {
    const root = await mkdtemp(join(tmpdir(), "ulvia-source-monolith-"));
    try {
        await writeJson(join(root, "definition.json"), {
            kind: "source",
            capabilities: [capability("alpha")],
        });
        await expect(compileSourceFragments(root)).rejects.toThrow("capabilities/ source tree");
    } finally {
        await rm(root, { recursive: true, force: true });
    }
});

test("release publishes a Source and its mocks from the minimal authored source tree", async () => {
    const root = await mkdtemp(join(tmpdir(), "ulvia-source-release-"));
    try {
        const source = join(root, "example.publisher/example.source");
        const data = join(root, "data");
        await createSourceDirectory(source, ["queries/alpha.json", "queries/zeta.json"]);
        const expected = await admitSourceRelease(JSON.parse(await compileSourceFragments(source)), {
            get: async () => null,
        });
        await runCli(["release", source], {
            environment: { ULVIA_DATA_DIR: data },
            log: () => undefined,
        });
        const releases = new LocalSourceReleases(join(data, "repository"));
        const published = await releases.get("example.publisher/example.source", "1.0.0");
        expect(published?.digest).toBe(expected.digest);
        expect(published?.release.capabilities[0]?.mocks).toEqual(expected.release.capabilities[0]?.mocks);
    } finally {
        await rm(root, { recursive: true, force: true });
    }
});

async function createSourceDirectory(root: string, paths: readonly string[]): Promise<void> {
    await writeJson(join(root, "definition.json"), {
        kind: "source",
        protocol: "ulvia-source/v1",
        schemaDialect: "ulvia-schema/v1",
        sourceId: "example.publisher/example.source",
        hostname: await sourceHostname("example.publisher/example.source"),
        requires: [],
        publishedAt: "2026-12-12T00:00:00Z",
        name: "Example Source",
        version: "1.0.0",
        publisherId: "example.publisher",
    });
    for (const path of paths) {
        const id = path.endsWith("alpha.json") ? "alpha" : "zeta";
        await writeJson(join(root, "capabilities", path), capability(id));
    }
    await writeJson(join(root, "mocks", "alpha", "success.json"), {
        capabilityId: "alpha",
        ...mock("success"),
    });
}

function capability(id: string) {
    return {
        id,

        access: "public",
        behavior: { sensitive: false, effect: "query", execution: "sync" },
        input: { type: "object", properties: {}, required: [] },
        output: {
            type: "object",
            properties: { value: { type: "string", maxLength: 16 } },
            required: ["value"],
        },
        errors: [],
        bindings: [
            {
                id: "http",
                transport: "http",
                method: "GET",
                path: `/v1/${id}`,
                input: {},
                response: { successStatuses: [200], contentTypes: ["application/json"], errorStatuses: {} },
            },
        ],
    };
}

function mock(id: string) {
    return { id, input: {}, outcome: { kind: "success", output: { value: "ok" } } };
}

async function writeJson(path: string, value: unknown): Promise<void> {
    await mkdir(join(path, ".."), { recursive: true });
    await writeFile(path, `${JSON.stringify(value, null, 4)}\n`);
}
