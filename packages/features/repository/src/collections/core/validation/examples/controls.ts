import { parseHTML } from "linkedom";
import type { CollectionRelease } from "../../../interfaces/CollectionRelease";
import type { CollectionExample } from "../../../interfaces/CollectionExample";
import { invalid } from "../../errors";

/** Only explicitly identified component instances and their declared settings are exposed. */
export function validateExampleControls(release: CollectionRelease, example: CollectionExample): void {
    const { document } = parseHTML(`<body>${example.document.html}</body>`);
    const seen = new Set<string>();
    for (const [i, control] of (example.controls ?? []).entries()) {
        const path = `$.examples[${example.id}].controls[${i}]`;
        const key = `${control.target}/${control.setting}`;
        if (seen.has(key)) {
            invalid("duplicate example control", path);
        }
        seen.add(key);
        const targets = [...document.querySelectorAll("[id]")].filter((node) => node.id === control.target);
        const bloc = release.blocs.find(({ id }) => id === targets[0]?.getAttribute("cms-bloc"));
        if (
            targets.length !== 1 ||
            bloc?.kind !== "component" ||
            !bloc.settings?.some(({ id }) => id === control.setting)
        ) {
            invalid("control requires one local component instance and a declared setting", path);
        }
    }
}
