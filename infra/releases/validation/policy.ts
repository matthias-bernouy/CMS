/** Every release must explicitly review its predecessor and update the real native journey. */
export const UPGRADE_TARGET_VERSION = "1.0.27";
export const UPGRADE_SOURCE_VERSION = "1.0.25";
export const UPGRADE_SOURCE_REVISION = "9a271c3618a895d9567c7e5c391da635c8ebab2f";

export function assertReviewedUpgrade(version: string) {
    if (version !== UPGRADE_TARGET_VERSION) {
        throw new Error(
            `No reviewed upgrade baseline configured for ${version}. Review the predecessor and native upgrade journey in infra/releases/validation/policy.ts before validating or publishing this release.`,
        );
    }
}
