import { createHash } from "node:crypto";
import { parseSourceInstallationReference } from "@bernouy/ulvia-sources/runtime";
import type { SourceInstallationReference } from "@bernouy/ulvia-sources/runtime";
import { canonicalizeIJson } from "@bernouy/ulvia-sources/language/protocol";

/** Official logical runtime identity is stable across release/build/key rotation and distinct from a CMS ID. */
export function officialSourceIdentity(value: SourceInstallationReference) {
    const reference = parseSourceInstallationReference(value);
    const { installationId: _installation, ...scope } = reference;
    const digest = (domain: string, input: object) =>
        createHash("sha256").update(`${domain}\0`).update(canonicalizeIJson(input)).digest("hex");
    const runtime = digest("ulvia-official-source-runtime/v1", scope);
    const credentials = digest("ulvia-official-source-credentials/v1", reference).toUpperCase();
    return Object.freeze({
        runtimeInstanceId: `source-${runtime}`,
        credentialRef: `\${SOURCE_FORWARD_${credentials}}`,
        gatewayCredentialRef: `\${SOURCE_RETURN_${credentials}}`,
    });
}
