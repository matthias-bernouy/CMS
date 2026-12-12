import { parseHTML } from "linkedom";
import { parseStrictJson } from "@bernouy/ulvia-sources/language/protocol";
import { validatePageDocument } from "@bernouy/content/page-document";
import type { PageDocument } from "@bernouy/content/page-document";
import type { CollectionRelease } from "../../interfaces/CollectionRelease";
import type { CollectionExample } from "../../interfaces/CollectionExample";

export type ExampleSettingOverrides = Readonly<Record<string, string | number | boolean>>;
export function parseExampleSettingOverrides(value: string | null): ExampleSettingOverrides {
    if (!value) {
        return {};
    }
    const source = parseStrictJson(value, 4096, 4);
    if (
        !source ||
        typeof source !== "object" ||
        Array.isArray(source) ||
        Object.keys(source).length > 16 ||
        Object.values(source).some(
            (value) =>
                !["string", "number", "boolean"].includes(typeof value) ||
                (typeof value === "number" && !Number.isFinite(value)),
        )
    ) {
        throw new TypeError("Invalid example settings");
    }
    return source as ExampleSettingOverrides;
}

export function applyExampleSettings(
    release: CollectionRelease,
    example: CollectionExample,
    source: PageDocument,
    overrides: ExampleSettingOverrides,
    dependencies: readonly CollectionRelease[],
): PageDocument {
    if (Object.keys(overrides).length === 0) {
        return source;
    }
    const { document } = parseHTML(`<html><body>${source.html}</body></html>`);
    for (const [key, value] of Object.entries(overrides)) {
        const control = example.controls?.find(({ target, setting }) => key === `${target}/${setting}`);
        if (!control) {
            throw new TypeError("Setting is not exposed by this example");
        }
        const node = [...document.querySelectorAll("[id]")].find((node) => node.id === control.target);
        const bloc = release.blocs.find(({ id }) => id === node?.getAttribute("cms-bloc"));
        const setting =
            bloc?.kind === "component" ? bloc.settings?.find(({ id }) => id === control.setting) : undefined;
        if (
            !node ||
            !setting ||
            (setting.type === "boolean"
                ? typeof value !== "boolean"
                : setting.type === "string"
                  ? typeof value !== "string"
                  : typeof value !== "number")
        ) {
            throw new TypeError("Setting type mismatch");
        }
        if (typeof value === "boolean") {
            if (value) {
                node.setAttribute(setting.id, "");
            } else {
                node.removeAttribute(setting.id);
            }
        } else {
            node.setAttribute(setting.id, String(value));
        }
    }
    const html = document.body.innerHTML;
    try {
        validatePageDocument(
            html,
            [release, ...dependencies].flatMap((release) =>
                release.blocs.map((bloc) => ({ ...bloc, markupHTML: bloc.markup })),
            ),
        );
    } catch {
        throw new TypeError("Example setting value violates its declaration");
    }
    return { html };
}
