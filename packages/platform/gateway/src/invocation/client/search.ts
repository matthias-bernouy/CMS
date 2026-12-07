/** Stable lexical ranking for bounded capability metadata, without model inference. */
const ignored = new Set(
    "a an the to for of in on by from with and or how can i please ulvia capability capabilities tool tools".split(" "),
);
const aliases: Readonly<Record<string, string>> = {
    read: "get",
    retrieve: "get",
    fetch: "get",
    edit: "update",
    modify: "update",
    remove: "delete",
    find: "search",
    docs: "documentation",
    document: "documentation",
};
function words(value: string): string[] {
    return value
        .replace(/([a-z])([A-Z])/gu, "$1 $2")
        .toLowerCase()
        .split(/[^a-z0-9]+/u)
        .filter((word) => word && !ignored.has(word))
        .map((word) => {
            const singular = word.endsWith("s") && word.length > 3 ? word.slice(0, -1) : word;
            return aliases[word] ?? aliases[singular] ?? singular;
        });
}
export function searchCatalogue<T>(
    items: readonly T[],
    query: string | undefined,
    metadata: (item: T) => string,
    identities: (item: T) => readonly string[] = () => [],
): T[] {
    if (items.length > 4096 || (query?.length ?? 0) > 2048) {
        throw new RangeError("Capability search bounds exceeded");
    }
    const terms = [...new Set(words(query ?? ""))];
    if (!terms.length) {
        return query?.trim() ? [] : [...items];
    }
    return items
        .map((item, index) => {
            const text = metadata(item);
            const ids = identities(item);
            const identityTokens = new Set(ids.flatMap(words));
            const tokens = new Set(words(text));
            const exact = ids.some((id) => id.toLowerCase() === query?.trim().toLowerCase());
            const score =
                (exact ? 100 : 0) +
                terms.reduce(
                    (total, term) => total + (tokens.has(term) ? 1 : 0) + (identityTokens.has(term) ? 4 : 0),
                    0,
                );
            return { item, index, score };
        })
        .filter(({ score }) => score > 0)
        .sort((left, right) => right.score - left.score || left.index - right.index)
        .map(({ item }) => item);
}
