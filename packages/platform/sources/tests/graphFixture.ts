import { admitSourceRelease } from "@bernouy/ulvia-sources";
import type { AdmittedSourceRelease } from "@bernouy/ulvia-sources";
import { sourceFixture } from "./fixture";

export async function sourceGraphFixture() {
    const sources = new Map<string, AdmittedSourceRelease>();
    const reader = { get: async (id: string, version: string) => sources.get(`${id}\0${version}`) ?? null };
    let parent: AdmittedSourceRelease | undefined;
    for (const name of ["base", "middle", "leaf"]) {
        const value = await sourceFixture(`example/${name}`);
        const source = await admitSourceRelease(
            {
                ...value,
                capabilities: value.capabilities.map((capability) => ({
                    ...capability,
                    id: `notes.${name}`,
                    bindings: capability.bindings.map((binding) => ({ ...binding, path: `/${name}` })),
                })),
                ...(parent
                    ? {
                          extends: {
                              sourceId: parent.release.sourceId,
                              version: parent.release.version,
                              digest: parent.digest,
                          },
                      }
                    : {}),
            },
            reader,
        );
        sources.set(`${source.release.sourceId}\0${source.release.version}`, source);
        parent = source;
    }
    return { sources: [...sources.values()], leaf: parent!, reader };
}
