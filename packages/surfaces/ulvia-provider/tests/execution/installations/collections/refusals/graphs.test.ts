import { expect, test } from "bun:test";
import {
    CollectionInstallationError,
    CollectionStore,
    MemoryCollectionStorage,
} from "@bernouy/repository/collections/installations";
import { invokeHttp, resolvedContract } from "../../../messages/fixtures";
import { dependency, release, refusalFixture } from "./fixture";

test("missing dependency, incompatible version, missing resource and cycle retain structured reasons", async () => {
    const f = await refusalFixture();
    await expect(f.store.install("empty", f.consumer.digest, 0)).rejects.toMatchObject({
        details: { reason: "DEPENDENCY_MISSING" },
    });
    const wrongVersion = await f.store.importRelease(
        release("versioned", false, [{ ...dependency, versionRange: "^2.0.0" }]),
    );
    await expect(f.store.install("default", wrongVersion.digest, 1)).rejects.toMatchObject({
        details: { reason: "DEPENDENCY_VERSION_MISMATCH", installedVersion: "1.0.0", versionRange: "^2.0.0" },
    });
    const missing = await f.store.importRelease(
        release("missing", false, [
            { ...dependency, imports: { ...dependency.imports, blocs: [{ id: "ulvia--foundation--absent" }] } },
        ]),
    );
    await expect(f.store.install("default", missing.digest, 1)).rejects.toMatchObject({
        details: { reason: "DEPENDENCY_RESOURCE_MISSING" },
    });
    const store = new CollectionStore(new MemoryCollectionStorage());
    const first = await store.importRelease(
        release("first", true, [
            {
                ...dependency,
                collectionId: "ulvia/second",
                imports: { blocs: [{ id: "ulvia--second--button" }], themeTokens: [] },
            },
        ]),
    );
    const second = await store.importRelease(
        release("second", true, [
            {
                ...dependency,
                collectionId: "ulvia/first",
                imports: { blocs: [{ id: "ulvia--first--button" }], themeTokens: [] },
            },
        ]),
    );
    await expect(
        store.installMany("cycle", [{ digest: first.digest }, { digest: second.digest }], 0),
    ).rejects.toBeInstanceOf(CollectionInstallationError);
    expect(await store.snapshot("cycle")).toMatchObject({ revision: 0, collections: [] });
    expect((await f.store.snapshot("default")).revision).toBe(1);
});

test("duplicate installation targets leave state unchanged and successful graphs remain order-independent", async () => {
    const f = await refusalFixture(true);
    await expect(
        f.store.installMany("empty", [{ digest: f.consumer.digest }, { digest: f.consumer.digest }], 0),
    ).rejects.toMatchObject({ details: { reason: "DUPLICATE_COLLECTION" } });
    expect(await f.store.snapshot("empty")).toMatchObject({ revision: 0, collections: [] });
    expect(
        await f.store.installMany("empty", [{ digest: f.consumer.digest }, { digest: f.foundation.digest }], 0),
    ).toMatchObject({ revision: 1 });
    expect((await f.store.snapshot("default")).collections).toHaveLength(1);
});

test("long dependency cycles return a bounded path instead of violating the error output schema", async () => {
    const f = await refusalFixture();
    const targets = [];
    for (let index = 0; index < 40; index += 1) {
        const next = `node-${(index + 1) % 40}`;
        const artifact = await f.store.importRelease(
            release(`node-${index}`, true, [
                {
                    ...dependency,
                    collectionId: `ulvia/${next}`,
                    imports: { blocs: [{ id: `ulvia--${next}--button` }], themeTokens: [] },
                },
            ]),
        );
        targets.push({ ...f.input.targets[0]!, collectionId: artifact.release.collectionId, digest: artifact.digest });
    }
    const response = await invokeHttp(
        await resolvedContract("ulvia/cms.installations"),
        f.dispatcher,
        "install-collections",
        { expectedRevision: 1, targets },
        "en",
    );
    expect(response.status).toBe(422);
    const value = await response.json();
    expect(value.error.output).toMatchObject({ reason: "DEPENDENCY_CYCLE", truncated: true });
    expect(value.error.output.dependencyPath).toHaveLength(32);
    expect((await f.store.snapshot("default")).revision).toBe(1);
});

test("an absent indirect dependency retains its reason in either target order", async () => {
    const f = await refusalFixture();
    const middle = await f.store.importRelease(release("middle", true, [dependency]));
    const outer = await f.store.importRelease(
        release("outer", false, [
            {
                ...dependency,
                collectionId: "ulvia/middle",
                imports: { blocs: [{ id: "ulvia--middle--button" }], themeTokens: [] },
            },
        ]),
    );
    for (const artifacts of [
        [outer, middle],
        [middle, outer],
    ]) {
        await expect(
            f.store.installMany(
                "empty",
                artifacts.map(({ digest }) => ({ digest })),
                0,
            ),
        ).rejects.toMatchObject({
            details: {
                reason: "DEPENDENCY_MISSING",
                collectionId: "ulvia/middle",
                dependencyCollectionId: "ulvia/foundation",
            },
        });
        expect(await f.store.snapshot("empty")).toMatchObject({ revision: 0, collections: [] });
    }
});
