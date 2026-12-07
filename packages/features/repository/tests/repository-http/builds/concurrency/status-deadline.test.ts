import { expect, test } from "bun:test";
import { join } from "node:path";
import { FilesystemRepositoryPublicationRegistry } from "repository/repository/filesystem/mutations/publicationRegistry";
import { LocalCollectionRepository } from "repository/repository/filesystem/artifacts/collections";
import type { PublicationEnvelope, RepositoryPublicationResult } from "repository/repository/publication/types";
import { encodePublicationUpload } from "repository/repository/publication/protocol";
import { sourceFixture } from "../../../../../../../tests/fixtures/repository/sourceBuild";
import { ownerFixture, jsonRequest } from "../../publicationFixtures";

class PausedFinalization extends FilesystemRepositoryPublicationRegistry {
    readonly entered = Promise.withResolvers<void>();
    readonly resume = Promise.withResolvers<void>();
    override buildCollection(
        envelope: PublicationEnvelope,
        finalize: (publish: () => Promise<RepositoryPublicationResult>) => Promise<RepositoryPublicationResult>,
        signal?: AbortSignal,
    ) {
        return super.buildCollection(
            envelope,
            (publish) =>
                finalize(async () => {
                    this.entered.resolve();
                    await this.resume.promise;
                    return publish();
                }),
            signal,
        );
    }
}

test("build-status remains available behind an active publication ownership fence", async () => {
    const f = await sourceFixture();
    const root = join(f.root, "status-deadline");
    const registry = new PausedFinalization(root);
    const { application: app, owner } = await ownerFixture(root, "publisher", registry);
    let building: Promise<unknown> | undefined;
    let status: Promise<Response> | undefined;
    const cancellation = new AbortController();
    try {
        const bytes = encodePublicationUpload({
            kind: "collection",
            canonicalJson: f.admission.canonicalJson,
            sourceJson: f.sourceJson,
            assets: f.admission.release.assets.map(({ id, byteLength, digest }) => ({ id, byteLength, digest })),
        });
        const scope = { namespace: "publisher", namespaceRevision: 1 };
        const upload = await app.service.publications.begin(scope, owner.accountId, {
            stream: new Blob([bytes]).stream(),
        });
        const input = { ...scope, uploadId: upload.uploadId };
        const asset = f.admission.release.assets[0]!;
        await app.service.publications.asset(
            { ...input, assetId: asset.id, contentDigest: asset.digest },
            owner.accountId,
            { stream: f.admission.assets[0]!.bytes.stream() },
        );
        // Prewarm the admitted HTTP fixture before exercising cancellation.
        await app.handle(new Request("https://repository.example/.cms/call/ulvia/repository/v1/info"));
        building = app.service.publications.build(input, owner.accountId);
        await registry.entered.promise;
        status = app.handle(
            new Request(
                jsonRequest(
                    "/v1/uploads/build-status",
                    owner.token,
                    { ...input, operationId: crypto.randomUUID() },
                    "QUERY",
                ),
                { signal: cancellation.signal },
            ),
        );
        const response = await Promise.race([
            status,
            Bun.sleep(500).then(() => {
                throw new Error("Status blocked by finalization");
            }),
        ]);
        expect(response.status).toBe(404);
        expect(await new LocalCollectionRepository(root).getMetadata("publisher", "publisher/kit", "1.0.0")).toBeNull();
        registry.resume.resolve();
        await building;
        // The nonexistent operation is refused without waiting for publication completion.
        expect((await status).status).toBe(404);
        expect(
            (await new LocalCollectionRepository(root).getMetadata("publisher", "publisher/kit", "1.0.0"))?.digest,
        ).toBe(f.admission.digest);
    } finally {
        registry.resume.resolve();
        await Promise.allSettled([building, status]);
        await app.close();
        await f.close();
    }
}, 10_000);

test("private immutable source reads coexist with a stable ownership fence and still refuse other actors", async () => {
    const f = await sourceFixture();
    const { application: app, owner } = await ownerFixture(join(f.root, "source-read"));
    const entered = Promise.withResolvers<void>();
    const resume = Promise.withResolvers<void>();
    let held: Promise<void> | undefined;
    let reading: ReturnType<typeof app.service.sources.getCollection> | undefined;
    try {
        await app.registry.publish(f.envelope);
        const input = { namespace: "publisher", namespaceRevision: 1, collectionId: "publisher/kit", version: "1.0.0" };
        const other = await app.account("other");
        await expect(app.service.sources.getCollection(input, other.accountId)).rejects.toMatchObject({
            code: "REJECTED",
        });
        held = app.namespaces.execute(
            owner.accountId,
            "publisher",
            1,
            async () => {
                entered.resolve();
                await resume.promise;
            },
            undefined,
            true,
        );
        await entered.promise;
        reading = app.service.sources.getCollection(input, owner.accountId);
        expect(await Promise.race([reading.then(() => true), Bun.sleep(500).then(() => false)])).toBe(true);
        expect(await reading).toMatchObject({ releaseDigest: f.admission.digest });
    } finally {
        resume.resolve();
        await Promise.allSettled([held, reading]);
        await app.close();
        await f.close();
    }
}, 10_000);
