import { expect, test } from "bun:test";
import { mkdir, readFile, writeFile, rm, symlink } from "node:fs/promises";
import { join } from "node:path";
import { publicationBuildTracking } from "repository/repository/authoring/publication/buildReceipt";
import { RemoteRepositoryClient } from "repository/repository/publication/client";
import { sourceFixture } from "../../../../../../../tests/fixtures/repository/sourceBuild";
import { ownerFixture } from "../../publicationFixtures";

test.each(["receipt", "status"])(
    "a restarted client resumes after losing the %s without duplicate uploads or commands",
    async (stage) => {
        const f = await sourceFixture();
        const root = join(f.root, "repository");
        const { application: app, credential } = await ownerFixture(root);
        const prepared = join(f.root, "prepared");
        await mkdir(prepared);
        const tracking = publicationBuildTracking(prepared, f.admission.digest, credential);
        let uploads = 0;
        let builds = 0;
        let lost = false;
        const keys: (string | null)[] = [];
        const request = async (url: URL, init: RequestInit) => {
            if (url.pathname.endsWith("/uploads")) {
                uploads++;
            }
            if (url.pathname.endsWith("/build")) {
                builds++;
                keys.push(new Headers(init.headers).get("idempotency-key"));
            }
            const response = await app.handle(new Request(url, init));
            if (!lost && url.pathname.endsWith(stage === "receipt" ? "/build" : "/build-status")) {
                lost = true;
                if (stage === "receipt") {
                    throw new Error("connection lost after command acceptance");
                }
                return Response.json(
                    { error: { code: "ACTOR_UNAVAILABLE", output: { message: "Session interrupted" } } },
                    { status: 403 },
                );
            }
            return response;
        };
        try {
            await expect(
                new RemoteRepositoryClient(credential.origin, credential, { request }).push(f.envelope, tracking),
            ).rejects.toThrow();
            const saved = await tracking.read();
            expect(saved?.operationId === null).toBe(stage === "receipt");
            const text = await readFile(join(prepared, "remote-build.json"), "utf8");
            expect(text).not.toContain("pat_");
            expect(text).not.toContain("sourceJson");
            const restarted = publicationBuildTracking(prepared, f.admission.digest, credential);
            expect(
                await new RemoteRepositoryClient(credential.origin, credential, { request }).push(
                    f.envelope,
                    restarted,
                ),
            ).toMatchObject({ digest: f.admission.digest, added: true });
            expect(uploads).toBe(1);
            expect(builds).toBe(stage === "receipt" ? 2 : 1);
            expect(new Set(keys).size).toBe(1);
            expect((await restarted.read())?.operationId).toBeString();
        } finally {
            await app.close();
            await f.close();
        }
    },
    15_000,
);

test("saved build identities are bound to exact content, repository and ownership; malformed records are never repaired", async () => {
    const f = await sourceFixture();
    const { application: app, credential } = await ownerFixture(join(f.root, "repository"));
    const prepared = join(f.root, "prepared");
    await mkdir(prepared);
    const tracking = publicationBuildTracking(prepared, f.admission.digest, credential);
    const reference = {
        uploadId: crypto.randomUUID(),
        operationId: crypto.randomUUID(),
        commandKey: crypto.randomUUID(),
    };
    try {
        expect(await tracking.read()).toBeNull();
        await tracking.write(reference);
        expect(await tracking.read()).toEqual(reference);
        for (const [digest, connection] of [
            [`sha256:${"0".repeat(64)}`, credential],
            [f.admission.digest, { ...credential, origin: "https://other.example" }],
            [f.admission.digest, { ...credential, repositoryId: "other" }],
            [f.admission.digest, { ...credential, namespace: "other" }],
            [f.admission.digest, { ...credential, revision: 2 }],
        ] as const) {
            await expect(publicationBuildTracking(prepared, digest, connection).read()).rejects.toThrow(
                "saved Repository build is invalid",
            );
        }
        const file = join(prepared, "remote-build.json");
        for (const text of [
            "{}",
            "{",
            "",
            "[]",
            "x".repeat(4097),
            JSON.stringify({ ...JSON.parse(await readFile(file, "utf8")), operationId: "not-an-id" }),
        ]) {
            await writeFile(file, text);
            await expect(tracking.read()).rejects.toMatchObject({ code: "REJECTED" });
            expect(await readFile(file, "utf8")).toBe(text);
        }
        const foreign = join(f.root, "foreign-build.json");
        await writeFile(foreign, "private foreign state");
        await rm(file);
        await symlink(foreign, file);
        await expect(tracking.read()).rejects.toThrow("saved Repository build is invalid");
        expect(await readFile(foreign, "utf8")).toBe("private foreign state");
    } finally {
        await app.close();
        await f.close();
    }
});
