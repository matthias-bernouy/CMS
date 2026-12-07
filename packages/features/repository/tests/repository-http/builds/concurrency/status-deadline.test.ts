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

test("reproduces build-status waiting behind finalization and continuing after its caller aborts", async () => {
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
        let settled = false;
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
        void status.then(
            () => {
                settled = true;
            },
            () => {
                settled = true;
            },
        );
        await Bun.sleep(50);
        cancellation.abort(new Error("caller deadline expired"));
        await Bun.sleep(50);
        expect(settled).toBe(false);
        expect(await new LocalCollectionRepository(root).getMetadata("publisher", "publisher/kit", "1.0.0")).toBeNull();
        registry.resume.resolve();
        await building;
        // Authorization still completes and reaches operation lookup despite the aborted request.
        expect((await status).status).toBe(404);
        expect(cancellation.signal.aborted).toBe(true);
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
