/** Every release must explicitly review its predecessor and update the real native journey. */
export const UPGRADE_TARGET_VERSION = "1.0.28";
export const UPGRADE_SOURCE_VERSION = "1.0.27";
export const UPGRADE_SOURCE_REVISION = "53c1f53c2241a0f4c11b42563610de2c767cdad9";

export function assertReviewedUpgrade(version: string) {
    if (version !== UPGRADE_TARGET_VERSION) {
        throw new Error(
            `No reviewed upgrade baseline configured for ${version}. Review the predecessor and native upgrade journey in infra/releases/validation/policy.ts before validating or publishing this release.`,
        );
    }
}
