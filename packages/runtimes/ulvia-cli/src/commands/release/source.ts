import type { SourceReleaseReader } from "@bernouy/ulvia-sources";
import { prepareSourceBundle } from "@bernouy/repository/repository/authoring/build";
import { basename } from "node:path";
import { resourceName } from "@bernouy/ulvia-sources/language/protocol";

/** Validate every declaration before reading its bounded, non-symbolic assets. */
export async function prepareSourceResource(directory: string, reader: SourceReleaseReader) {
    const { admission } = await prepareSourceBundle(directory, reader);
    if (basename(directory) !== resourceName(admission.release.sourceId)) {
        throw new TypeError("Source folder must match its sourceId");
    }
    return { kind: "source" as const, admission };
}
