import { expect, test } from "bun:test";
import { join } from "node:path";
import { encodePublicationUpload } from "repository/repository/publication/protocol";
import { sourceFixture } from "../../../../../../../tests/fixtures/repository/sourceBuild";
import { ownerFixture } from "../../publicationFixtures";

test("independent upload staging does not wait for finalization and ownership refusals leave staging untouched", async () => {
    const f = await sourceFixture();
    const { application: app, owner } = await ownerFixture(join(f.root, "repository"));
    const metadata = encodePublicationUpload({
        kind: "collection",
        canonicalJson: f.admission.canonicalJson,
        sourceJson: f.sourceJson,
        assets: f.admission.release.assets.map(({ id, digest, byteLength }) => ({ id, digest, byteLength })),
    });
    const input = { namespace: "publisher", namespaceRevision: 1 };
    const binary = () => ({ stream: new Blob([new Uint8Array(metadata)]).stream() });
    const entered = Promise.withResolvers<void>();
    const resume = Promise.withResolvers<void>();
    let held: Promise<void> | undefined;
    let staging: ReturnType<typeof app.service.publications.begin> | undefined;
    try {
        const other = await app.account("other");
        await expect(app.service.publications.begin(input, other.accountId, binary())).rejects.toMatchObject({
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
        staging = app.service.publications.begin(input, owner.accountId, binary());
        const finished = await Promise.race([staging.then(() => true), Bun.sleep(500).then(() => false)]);
        expect(finished).toBe(true);
        const receipt = await staging;
        expect(await app.uploads.describe(receipt.uploadId)).toMatchObject({
            owner: { accountId: owner.accountId, namespace: "publisher", namespaceRevision: 1 },
        });
        expect((await app.service.reads.catalogue({ kind: "collection", limit: 1 })).releases).toEqual([]);
    } finally {
        resume.resolve();
        await Promise.allSettled([held, staging]);
        await app.close();
        await f.close();
    }
}, 10_000);
