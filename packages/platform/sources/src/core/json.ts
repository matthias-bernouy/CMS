import { exactReference } from "./admission/fields";
import type { SourceReference } from "ulvia-sources/interfaces/SourceRelease";
import type { AdmittedSourceRelease } from "ulvia-sources/interfaces/SourceAdmission";
import { parseStrictJson } from "@bernouy/ulvia-sources/language/protocol";
import type { ContractBundleAsset } from "@bernouy/ulvia-sources/language";
import type { SourceReleaseReader } from "ulvia-sources/interfaces/SourceAdmission";
import { admitSourceRelease, prepareSourceRelease } from "./admission/index";

export async function admitSourceReleaseJson(
    bytes: string | Uint8Array,
    reader: SourceReleaseReader,
    assets: readonly ContractBundleAsset[] = [],
    expectedDigest?: string,
) {
    const admission = await admitSourceRelease(parseStrictJson(bytes, 8 * 1024 * 1024, 64), reader, assets);
    const text = typeof bytes === "string" ? bytes : new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    if (admission.canonicalJson !== text || (expectedDigest !== undefined && admission.digest !== expectedDigest)) {
        throw new TypeError("Source bytes or digest are not canonical");
    }
    return admission;
}

export async function verifyStoredSourceReleaseJson(
    bytes: string | Uint8Array,
    expectedDigest: string,
    reader: SourceReleaseReader,
) {
    const admission = await prepareSourceRelease(parseStrictJson(bytes, 8 * 1024 * 1024, 64), reader, null);
    const text = typeof bytes === "string" ? bytes : new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    if (admission.canonicalJson !== text || admission.digest !== expectedDigest) {
        throw new TypeError("Stored source bytes or digest mismatch");
    }
    return admission;
}

/** Verify a bounded exact parent graph before a transport follows any asset declaration. */
export async function verifySourceReleaseGraphJson(
    bytes: string | Uint8Array,
    digest: string,
    readParent: (pin: SourceReference) => Promise<string | Uint8Array>,
): Promise<AdmittedSourceRelease> {
    const active = new Set<string>();
    const verified = new Map<string, AdmittedSourceRelease>();
    let total = 0;
    async function visit(input: string | Uint8Array, expected: string): Promise<AdmittedSourceRelease> {
        total += typeof input === "string" ? new TextEncoder().encode(input).byteLength : input.byteLength;
        if (active.size >= 24 || active.has(expected) || total > 32 * 1024 * 1024) {
            throw new TypeError("Source parent graph exceeds its byte/depth bound or contains a cycle");
        }
        active.add(expected);
        const value = parseStrictJson(input, 8 * 1024 * 1024, 64) as Record<string, unknown>;
        const pin = value.extends === undefined ? null : exactReference(value.extends);
        const parent = pin ? await visit(await readParent(pin), pin.digest) : null;
        if (parent && (parent.release.sourceId !== pin!.sourceId || parent.release.version !== pin!.version)) {
            throw new TypeError("Source parent coordinate mismatch");
        }
        const result = await verifyStoredSourceReleaseJson(input, expected, {
            get: async (id, version) => verified.get(`${id}\0${version}`) ?? null,
        });
        const key = `${result.release.sourceId}\0${result.release.version}`;
        const previous = verified.get(key);
        if (previous && previous.digest !== result.digest) {
            throw new TypeError("Source parent graph contains conflicting exact coordinates");
        }
        verified.set(key, result);
        active.delete(expected);
        return result;
    }
    return visit(bytes, digest);
}
