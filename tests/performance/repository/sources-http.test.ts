import { expect, test } from "bun:test";
import { HttpProviderRepository } from "@bernouy/repository/providers/http";
import { admitSourceRelease } from "@bernouy/ulvia-sources";
import { sourceFixture } from "../../../packages/features/repository/tests/providers/sources/releases/fixture";

for (const count of [1, 64, 256, 1200]) {
    test(`Source execution views: ${count} releases retain bounded metadata reads`, async () => {
        const original = await sourceFixture();
        const sources =
            count > 512
                ? []
                : await Promise.all(
                      Array.from({ length: count }, (_, index) =>
                          admitSourceRelease(
                              { ...original.release, version: `1.0.${index}` },
                              { get: async () => null },
                              original.documentationAssets,
                          ),
                      ),
                  );
        let pages = 0;
        let reads = 0;
        let active = 0;
        let maximum = 0;
        const seen = new Set<string>();
        const repository = new HttpProviderRepository("sources", "https://repository.example", {
            request: async (url, init) => {
                if (url.pathname.endsWith("/catalogue")) {
                    pages++;
                    const input = JSON.parse(String(init.body)) as { kind: string; cursor?: string; limit: number };
                    expect(input.kind).toBe("source");
                    expect(input.limit).toBe(100);
                    const start = Number(input.cursor ?? 0);
                    const end = Math.min(start + input.limit, count);
                    return Response.json({
                        releases: Array.from({ length: end - start }, (_, offset) => {
                            const index = start + offset;
                            return {
                                kind: "source",
                                publisherId: "example",
                                id: "example/notes",
                                version: `1.0.${index}`,
                                digest: sources[index]?.digest ?? `sha256:${"a".repeat(64)}`,
                                metadata: { name: "Notes" },
                            };
                        }),
                        ...(end < count ? { nextCursor: String(end) } : {}),
                    });
                }
                const version = decodeURIComponent(url.pathname.split("/").at(-1)!);
                expect(seen.has(version)).toBe(false);
                seen.add(version);
                reads++;
                maximum = Math.max(maximum, ++active);
                await Bun.sleep(1);
                active--;
                return new Response(sources[Number(version.split(".")[2])]!.canonicalJson);
            },
        });
        if (count > 512) {
            await expect(repository.list("contract")).rejects.toThrow("execution bound");
            expect(reads).toBe(0);
        } else {
            expect(await repository.list("contract")).toHaveLength(count);
            expect(reads).toBe(count);
            expect(maximum).toBe(Math.min(4, count));
            // Warm small inventories reuse admissions; larger ones stay bounded by the 128-entry cache.
            seen.clear();
            expect(await repository.list("provider-manifest")).toHaveLength(count);
            expect(reads).toBe(count <= 128 ? count : count * 2);
        }
        expect(pages).toBe(Math.ceil(count / 100) * (count > 512 ? 1 : 2));
        expect(active).toBe(0);
    }, 20_000);
}
