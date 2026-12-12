import { compareContractReleases } from "@bernouy/ulvia-sources/language/compatibility";
import { canonicalizeIJson } from "@bernouy/ulvia-sources/language/protocol";
import type { AdmittedSourceRelease } from "ulvia-sources/interfaces/SourceAdmission";
import { sourceExecutionProjection } from "./projections";

/** API compatibility and administrative changes remain independently reviewable. */
export function compareSourceReleases(previous: AdmittedSourceRelease, next: AdmittedSourceRelease) {
    return Object.freeze({
        api: compareContractReleases(
            sourceExecutionProjection(previous).api.release,
            sourceExecutionProjection(next).api.release,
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
