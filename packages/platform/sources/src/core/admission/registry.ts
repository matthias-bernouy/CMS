import type { AdmittedSourceRelease } from "ulvia-sources/interfaces/SourceAdmission";

const verified = new WeakSet<AdmittedSourceRelease>();

export function retainSourceAdmission(source: AdmittedSourceRelease): void {
    verified.add(source);
}

export function assertSourceAdmission(source: AdmittedSourceRelease): void {
    if (!verified.has(source)) {
        throw new TypeError("Source requires verified admission");
    }
}
