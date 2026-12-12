import { expect, test } from "bun:test";
import { convertCollectionSourcesToV2 } from "@bernouy/repository/collections/build";
import { conversionOracle } from "./oracle";
function source(copy: string) {
    return {
        files: [
            { path: "definition.json", content: JSON.stringify({ protocol: "ulvia-collection/v1", version: "1.0.0" }) },
            {
                path: "blocs/panel/definition.json",
                content: JSON.stringify({
                    id: "proof--ui--panel",
                    categories: ["category"],
                    examples: ["panel"],
                    defaultExample: "panel",
                }),
            },
            { path: "examples/panel/definition.json", content: JSON.stringify({ id: "panel" }) },
            { path: "examples/panel/document.html", content: `<div cms-bloc="proof--ui--panel">${copy}</div>` },
        ],
    };
}
test("conversion performance evidence rejects stale source, altered insertion bytes and lost usage documents", () => {
    const old = source("Old copy"),
        current = source("Current copy");
    const converted = convertCollectionSourcesToV2(JSON.stringify(current));
    expect(() => conversionOracle(current)(converted)).not.toThrow();
    expect(() => conversionOracle(old)(converted)).toThrow("conversion-fresh-document");
    for (const path of ["blocs/panel/initial.html", "blocs/panel/presentation.html", "examples/panel/document.html"]) {
        const output = JSON.parse(converted.sourceJson!);
        output.files.find((file: { path: string }) => file.path === path).content = "Truncated";
        expect(() => conversionOracle(current)({ ...converted, sourceJson: JSON.stringify(output) })).toThrow();
    }
});
