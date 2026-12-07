import { expect, test } from "bun:test";
import { join } from "node:path";
import { FilesystemRepositoryPublicationRegistry } from "repository/repository/filesystem/mutations/publicationRegistry";
import { LocalCollectionRepository } from "repository/repository/filesystem/artifacts/collections";
import { FilesystemRepositorySourceStore } from "repository/repository/sources/filesystem";
import { RemoteRepositoryClient } from "repository/repository/publication/client";
import type { PublicationEnvelope, RepositoryPublicationResult } from "repository/repository/publication/types";
import { sourceFixture } from "../../../../../../../tests/fixtures/repository/sourceBuild";
import { ownerFixture } from "../../publicationFixtures";

class PausedBuild extends FilesystemRepositoryPublicationRegistry {
    readonly entered = Promise.withResolvers<void>();
    readonly resume = Promise.withResolvers<void>();
    override buildCollection(
        envelope: PublicationEnvelope,
        finalize: (publish: () => Promise<RepositoryPublicationResult>) => Promise<RepositoryPublicationResult>,
        signal?: AbortSignal,
    ) {
        return super.buildCollection(
            envelope,
            async (publish) => {
                this.entered.resolve();
                await this.resume.promise;
                return finalize(publish);
            },
            signal,
        );
    }
}

test("reproduces one failed status poll aborting publication while its real remote build later succeeds", async () => {
    const f = await sourceFixture();
    const root = join(f.root, "poll-recovery");
    const registry = new PausedBuild(root);
    const { application: app, credential } = await ownerFixture(root, "publisher", registry);
    let polls = 0;
    let loseResponse = true;
    const client = new RemoteRepositoryClient("https://repository.example", credential, {
        request: async (url, init) => {
            if (url.pathname.endsWith("/build-status")) {
                polls++;
                if (loseResponse) {
                    await registry.entered.promise;
                    return Response.json(
                        { error: { code: "CORE_UNAVAILABLE", output: { message: "Transient proxy failure" } } },
                        { status: 502 },
                    );
                }
            }
            return app.handle(new Request(url, init));
        },
    });
    try {
        await expect(client.push(f.envelope)).rejects.toThrow("Repository source build failed (HTTP 502).");
        expect(polls).toBe(1);
        const releases = new LocalCollectionRepository(root);
        expect(await releases.getMetadata("publisher", "publisher/kit", "1.0.0")).toBeNull();
        registry.resume.resolve();
        let visible = false;
        for (let i = 0; i < 200; i++) {
            if (await releases.getMetadata("publisher", "publisher/kit", "1.0.0")) {
                visible = true;
                break;
            }
            await Bun.sleep(10);
        }
        expect(visible).toBe(true);
        expect(await new FilesystemRepositorySourceStore(root).get("publisher", "publisher/kit", "1.0.0")).toEqual({
            sourceJson: f.sourceJson,
            releaseDigest: f.admission.digest,
        });
        loseResponse = false;
        expect(await client.push(f.envelope)).toEqual({ added: false, digest: f.admission.digest });
        expect(await releases.listMetadata()).toHaveLength(1);
    } finally {
        registry.resume.resolve();
        await app.close();
        await f.close();
    }
}, 10_000);
