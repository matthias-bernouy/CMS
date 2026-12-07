import { expect, test } from "bun:test";
import { join } from "node:path";
import { mkdir } from "node:fs/promises";
import { FilesystemRepositoryPublicationRegistry } from "repository/repository/filesystem/mutations/publicationRegistry";
import { publicationBuildTracking } from "repository/repository/authoring/publication/buildReceipt";
import { RemoteRepositoryClient } from "repository/repository/publication/client";
import { sourceFixture } from "../../../../../../../tests/fixtures/repository/sourceBuild";
import { ownerFixture } from "../../publicationFixtures";

class TransientFailure extends FilesystemRepositoryPublicationRegistry {
    calls = 0;
    override async buildCollection(...args: Parameters<FilesystemRepositoryPublicationRegistry["buildCollection"]>) {
        if (++this.calls === 1) {
            throw new Error("Temporary compiler dependency failure");
        }
        return super.buildCollection(...args);
    }
}

test("an explicitly retried terminal technical failure uses a new command key and the same exact upload", async () => {
    const f = await sourceFixture();
    const root = join(f.root, "repository");
    const registry = new TransientFailure(root);
    const { application: app, credential } = await ownerFixture(root, "publisher", registry);
    await mkdir(join(f.root, "prepared"));
    const tracking = publicationBuildTracking(join(f.root, "prepared"), f.admission.digest, credential);
    let uploads = 0;
    const keys: (string | null)[] = [];
    const request = async (url: URL, init: RequestInit) => {
        if (url.pathname.endsWith("/uploads")) {
            uploads++;
        }
        if (url.pathname.endsWith("/build")) {
            keys.push(new Headers(init.headers).get("idempotency-key"));
        }
        return app.handle(new Request(url, init));
    };
    try {
        await expect(
            new RemoteRepositoryClient(credential.origin, credential, { request }).push(f.envelope, tracking),
        ).rejects.toMatchObject({ status: 503 });
        const failed = await tracking.read();
        expect(failed?.operationId).toBeNull();
        expect(registry.calls).toBe(1);
        expect(
            await new RemoteRepositoryClient(credential.origin, credential, { request }).push(f.envelope, tracking),
        ).toMatchObject({ digest: f.admission.digest, added: true });
        expect(uploads).toBe(1);
        expect(registry.calls).toBe(2);
        expect(new Set(keys).size).toBe(2);
        expect((await tracking.read())?.uploadId).toBe(failed?.uploadId);
    } finally {
        await app.close();
        await f.close();
    }
}, 15_000);
