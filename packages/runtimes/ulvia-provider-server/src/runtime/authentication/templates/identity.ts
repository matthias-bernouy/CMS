import { createHash } from "node:crypto";

/** Stable private v1 business identity; the instanceId label denotes the selected recipient runtime. */
export function templateServiceIdentity(
    value: Readonly<{ installationId: string; endpoint: string; accountId: string; instanceId: string }>,
) {
    const target = {
        installationId: value.installationId,
        endpoint: value.endpoint,
        accountId: value.accountId,
        instanceId: value.instanceId,
    };
    if (Object.values(target).some((field) => typeof field !== "string" || !field.length || field.length > 2048)) {
        throw new TypeError("Invalid selected Templates business identity");
    }
    return createHash("sha256").update(JSON.stringify(target)).digest("hex");
}
