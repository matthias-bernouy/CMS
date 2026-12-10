import { expect, test } from "bun:test";
import { validatePageDocument } from "@bernouy/content/page-document";
import { verifyCollectionPublicationEvolution } from "repository/collections/core/admission/evolution";
import { parseCollectionRelease } from "repository/collections/core/parsing/parseCollectionRelease";
import { assertCompatibleCollectionUpgrade } from "repository/collections/installations/core/upgradeCompatibility";
import { collectionDocument } from "../../fixtures";
import { InMemoryContentRepository, ValidatingContentRepository } from "@bernouy/content";
import { CollectionStore } from "repository/collections/installations/core/CollectionStore";
import { MemoryCollectionStorage } from "repository/collections/installations/default-implementation/memory/MemoryCollectionStorage";
import { withInstalledCollections } from "repository/collections/integration/content/installedRepository";
import { CollectionUpgradeService } from "repository/collections/installations/upgrades/runtime/CollectionUpgradeService";
import { MemorySiteUpgradeStorage } from "repository/site-upgrades/memory";

test.each(["1.0.1", "1.1.0", "2.0.0"])("listed to hidden preserves the same stable identity in %s", async (version) => {
    const previous = parseCollectionRelease(collectionDocument());
    // Keep examples and every runtime contract unchanged: only catalogue visibility differs.
    const next = {
        ...previous,
        version,
        blocs: previous.blocs.map((bloc, index) => (index === 0 ? { ...bloc, catalogue: "hidden" as const } : bloc)),
    };
    await expect(verifyCollectionPublicationEvolution(previous, next)).resolves.toBeUndefined();
    expect(() => assertCompatibleCollectionUpgrade(previous, next)).not.toThrow();
});

test("a reviewed visibility-only patch keeps installed identities, Page bytes and another site's release", async () => {
    const collections = new CollectionStore(new MemoryCollectionStorage());
    const previous = await collections.importRelease(collectionDocument());
    const id = previous.release.blocs.find((bloc) => bloc.kind === "component")!.id;
    await collections.install("site-a", previous.digest, 0);
    await collections.install("site-b", previous.digest, 0);
    const local = new InMemoryContentRepository();
    const repository = new ValidatingContentRepository(withInstalledCollections(local, collections, "site-a"));
    await repository.createBloc({
        id: "fixture-parent",
        name: "Parent",
        group: "Fixtures",
        description: "",
        kind: "component",
        root: { accepts: ["div"] },
        markupHTML: '<slot name="content"></slot>',
        viewJS: "",
        slots: { content: { accepts: [{ kind: "any-component" }] } },
    });
    await repository.insertPage("/root", "Root", `<div cms-bloc="${id}"></div>`);
    await repository.insertPage(
        "/nested",
        "Nested",
        `<div cms-bloc="fixture-parent"><div cms-bloc="${id}" slot="content"></div></div>`,
    );
    const pages = await local.getAllPages();
    const target = await collections.importRelease({
        ...previous.release,
        version: "1.0.1",
        blocs: previous.release.blocs.map((bloc) => (bloc.id === id ? { ...bloc, catalogue: "hidden" } : bloc)),
    });
    const service = new CollectionUpgradeService(repository, collections, new MemorySiteUpgradeStorage(), {
        contributors: [],
        requiredConsumers: [],
        validateCapabilities: async () => [],
    });
    const targets = [{ digest: target.digest }];
    const plan = await service.plan("site-a", targets);
    expect(plan.issues).toEqual([]);
    expect(plan.status).toBe("applicable");
    expect((await service.apply("site-a", targets, plan.planDigest)).status).toBe("completed");
    expect(await local.getAllPages()).toEqual(pages);
    expect((await repository.getBlocsList()).some((bloc) => bloc.id === id)).toBe(false);
    expect((await repository.getBlocsList({ includeHidden: true })).some((bloc) => bloc.id === id)).toBe(true);
    for (const page of pages) {
        expect((await repository.updatePage({ id: page.id, visible: true }, page.revision))?.content).toBe(
            page.content,
        );
    }
    expect((await collections.readInstalled("site-b", previous.release.collectionId))!.collection.digest).toBe(
        previous.digest,
    );
});

test("hidden resources remain valid in explicit slots, generic slots and at Page roots", () => {
    const child = {
        id: "fixture-schedule-event",
        kind: "component" as const,
        root: { accepts: ["div" as const] },
        slots: {},
    };
    const parent = {
        id: "fixture-schedule",
        kind: "component" as const,
        root: { accepts: ["div" as const] },
        slots: { events: { accepts: [{ kind: "component" as const, tag: child.id }] } },
    };
    const html = `<div cms-bloc="${parent.id}"><div cms-bloc="${child.id}" slot="events"></div></div>`;
    expect(() => validatePageDocument(html, [parent], { hiddenBlocs: [child] })).not.toThrow();
    const broad = { ...parent, slots: { events: { accepts: [{ kind: "any-component" as const }] } } };
    expect(() => validatePageDocument(html, [broad], { hiddenBlocs: [child] })).not.toThrow();
    expect(() =>
        validatePageDocument(`<div cms-bloc="${child.id}"></div>`, [], { hiddenBlocs: [child] }),
    ).not.toThrow();
});
