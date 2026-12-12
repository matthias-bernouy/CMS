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

/** Preserve verified immutable metadata without retaining documentation/fixture blobs. */
export function sourceMetadata(source: AdmittedSourceRelease): AdmittedSourceRelease {
    assertSourceAdmission(source);
    if (!source.documentationAssets?.length && !source.fixtureAssets?.length) {
        return source;
    }
    const metadata: AdmittedSourceRelease = Object.freeze({
        kind: "admitted-source-release",
        release: source.release,
        canonicalJson: source.canonicalJson,
        digest: source.digest,
    });
    retainSourceAdmission(metadata);
    return metadata;
}
