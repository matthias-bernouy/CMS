import { canonicalizeIJson } from "@bernouy/ulvia-sources/language/protocol";
import { assertCondition, requireRecord } from "../../../queries/types";
import type { prepareExampleRead } from "../recipe";

export const prepareDocumentRead: typeof prepareExampleRead = async (
    state,
    capability,
    binding,
    invalidation,
    index,
    other,
    foreignCookie,
    invalid,
) => {
    await state.prepare();
    const locale = index % 2 ? "fr" : "en";
    const offset = (index % 4) * 16;
    const blocId = state.current.release.blocs[0]!.id;
    const input =
        capability === "presentations.get"
            ? { collectionId: state.current.id, blocId, locale }
            : { collectionId: state.current.id, locale, offset, limit: 16 };
    const oracle = (value: unknown) => {
        const release = state.current.release;
        const label = (key: string) =>
            release.translations[locale]?.[key] ?? release.translations[release.locale]![key];
        const classify = (key: string) => ({ key, label: label(key) });
        const blocs = release.blocs.filter((bloc) => bloc.catalogue !== "hidden");
        const expected =
            capability === "presentations.get"
                ? {
                      collectionId: state.current.id,
                      blocId,
                      revision: state.revision,
                      releaseDigest: state.current.digest,
                      document: blocs[0]!.presentation,
                      renderPath: `/_content/collection-documents/${encodeURIComponent(state.current.id)}/${locale}/light/presentations/${blocId}/presentations/${blocId}--document.html`,
                  }
                : {
                      collectionId: state.current.id,
                      revision: state.revision,
                      total: blocs.length,
                      offset,
                      limit: 16,
                      items: blocs.slice(offset, offset + 16).map((bloc) => ({
                          id: bloc.id,
                          kind: bloc.kind,
                          label: label(bloc.label),
                          description: label(bloc.description),
                          category: classify(bloc.category!),
                          subcategory: classify(bloc.subcategory!),
                          tags: bloc.tags!.map(classify),
                          hasPresentation: true,
                      })),
                  };
        assertCondition(canonicalizeIJson(value) === canonicalizeIJson(expected), "document-exact-read");
    };
    if (invalidation) {
        assertCondition(
            (await state.client("ulvia/cms.content", capability, binding, input, oracle)).observation.validated,
            "document-prime",
        );
        await state.advance(index + 1);
    }
    return {
        async send() {
            return (await state.client("ulvia/cms.content", capability, binding, input, oracle)).observation;
        },
        async verify() {
            const before = canonicalizeIJson(await state.snapshot());
            const denied = await state.client("ulvia/cms.content", capability, binding, input, undefined, {
                httpCredentials: { cookie: foreignCookie },
            });
            assertCondition([401, 403].includes(denied.observation.status), "document-foreign-session");
            assertCondition(
                (await other("ulvia/cms.content", capability, binding, input)).observation.status === 404,
                "document-cross-instance",
            );
            await invalid(input);
            assertCondition(
                (await state.client("ulvia/cms.content", capability, binding, { ...input, locale: "invalid_locale" }))
                    .observation.status === 422,
                "document-invalid-locale",
            );
            if (capability === "blocs.catalogue") {
                const ids: string[] = [];
                for (let start = 0; start <= 64; start += 16) {
                    const page = await state.client("ulvia/cms.content", capability, binding, {
                        ...input,
                        offset: start,
                    });
                    const body = requireRecord(page.output);
                    assertCondition(
                        body.total === 64 && body.offset === start && Array.isArray(body.items),
                        "document-pagination",
                    );
                    ids.push(...body.items.map((row) => String(requireRecord(row).id)));
                }
                assertCondition(ids.length === 64 && new Set(ids).size === 64, "document-complete-pagination");
            }
            assertCondition(canonicalizeIJson(await state.snapshot()) === before, "document-refusal-mutated-state");
        },
    };
};
