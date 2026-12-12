/** Every release must explicitly review its predecessor and update the real native journey. */
export const UPGRADE_TARGET_VERSION = "1.0.29";
export const UPGRADE_SOURCE_VERSION = "1.0.28";
export const UPGRADE_SOURCE_REVISION = "44a020a7eb79d94602c5449d4d60d7c5e15e53ed";

export function assertReviewedUpgrade(version: string) {
    if (version !== UPGRADE_TARGET_VERSION) {
        throw new Error(
            `No reviewed upgrade baseline configured for ${version}. Review the predecessor and native upgrade journey in infra/releases/validation/policy.ts before validating or publishing this release.`,
        );
    }
}
