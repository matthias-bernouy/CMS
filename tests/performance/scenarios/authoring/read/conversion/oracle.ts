import { canonicalizeIJson } from "@bernouy/ulvia-sources/language/protocol";
import { assertCondition, requireRecord } from "../../../queries/types";
type Source = { files: readonly { path: string; content: string }[] };

/** Expected bytes come from the requested source, independently of conversion output. */
export function conversionOracle(source: Source) {
    const original = new Map(source.files.map((file) => [file.path, file.content]));
    return (value: unknown) => {
        const result = requireRecord(value);
        assertCondition(
            result.valid === true && result.changed === true && result.needsNewVersion === true,
            "conversion-result",
        );
        const output = requireRecord(JSON.parse(String(result.sourceJson)));
        const files = new Map((output.files as Source["files"]).map((file) => [file.path, file.content]));
        const expectedRoot = { ...JSON.parse(original.get("definition.json")!), protocol: "ulvia-collection/v2" };
        assertCondition(
            canonicalizeIJson(JSON.parse(files.get("definition.json")!)) === canonicalizeIJson(expectedRoot),
            "conversion-protocol",
        );
        for (const [path, content] of original) {
            if (!path.startsWith("blocs/") || !path.endsWith("/definition.json")) {
                continue;
            }
            const { categories, examples: _examples, defaultExample, ...definition } = JSON.parse(content);
            assertCondition(
                canonicalizeIJson(JSON.parse(files.get(path)!)) ===
                    canonicalizeIJson({ ...definition, category: categories[0] }),
                "conversion-taxonomy",
            );
            const directory = path.slice(0, -"definition.json".length);
            const document = original.get(`examples/${defaultExample}/document.html`)!;
            assertCondition(
                document !== undefined && files.get(directory + "initial.html") === document,
                "conversion-fresh-document",
            );
            if (definition.catalogue !== "hidden") {
                assertCondition(files.get(directory + "presentation.html") === document, "conversion-fresh-document");
            }
        }
        for (const [path, content] of original) {
            if (path.startsWith("examples/")) {
                assertCondition(files.get(path) === content, "conversion-retained-example");
            }
        }
    };
}
