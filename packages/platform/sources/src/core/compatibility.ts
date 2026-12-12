import { compareCapabilityApis } from "ulvia-sources/language/core/compatibility/compareContractReleases";
import { canonicalizeIJson } from "@bernouy/ulvia-sources/language/protocol";
import type { AdmittedSourceRelease } from "ulvia-sources/interfaces/SourceAdmission";

/** API compatibility and administrative changes remain independently reviewable. */
export function compareSourceReleases(previous: AdmittedSourceRelease, next: AdmittedSourceRelease) {
    return Object.freeze({
        api: compareCapabilityApis(
            { ...previous.release, identity: previous.release.sourceId, parent: previous.release.extends },
            { ...next.release, identity: next.release.sourceId, parent: next.release.extends },
        ),
        hostnameChanged: previous.release.hostname !== next.release.hostname,
        connectionChanged:
            canonicalizeIJson(previous.release.connection ?? null) !==
            canonicalizeIJson(next.release.connection ?? null),
        requirementsChanged: canonicalizeIJson(previous.release.requires) !== canonicalizeIJson(next.release.requires),
        delegationChanged:
            canonicalizeIJson(previous.release.delegation ?? null) !==
            canonicalizeIJson(next.release.delegation ?? null),
    });
}
