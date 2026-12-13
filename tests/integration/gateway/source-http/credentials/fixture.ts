import type { Db } from "mongodb";
import { EnvelopeSecretCrypto, LocalKekRingProvider } from "@bernouy/envelope-crypto";
import { MongoDekRepository } from "@bernouy/envelope-crypto/mongo";
import type { SourceCredentialIdentity } from "@bernouy/cms-gateway/source/credentials";

export const credentialIdentity: SourceCredentialIdentity = {
    instanceId: "cms:credentials",
    siteId: "default",
    sourceId: "example/notes",
    installationId: "retained-installation",
    direction: "forward",
    credentialRef: "${SOURCE_NOTES_FORWARD_1}",
};
export const FORWARD_SECRET = "source-credential-forward-known-test-secret";
export const RETURN_SECRET = "source-credential-return-known-test-secret";
export const credentialClock = () => "2026-12-13T10:00:00.000Z";
export function credentialCrypto(db: Db) {
    return new EnvelopeSecretCrypto(
        new LocalKekRingProvider("credential-test-kek", { "credential-test-kek": Buffer.alloc(32, 9) }),
        new MongoDekRepository(db.collection("source_credential_deks")),
    );
}
