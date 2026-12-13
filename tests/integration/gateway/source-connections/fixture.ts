import type { Db } from "mongodb";
import { EnvelopeSecretCrypto, LocalKekRingProvider } from "@bernouy/envelope-crypto";
import { MongoDekRepository } from "@bernouy/envelope-crypto/mongo";
import { SourceReturnConnections } from "@bernouy/cms-gateway/source/connections";
import { MongoSourceReturnConnectionStorage } from "@bernouy/cms-gateway/source/connections/mongo";
import { owner, configuration } from "../../../../packages/platform/gateway/tests/http/sources/connections/fixture";
import type { SourceReturnConnectionOwner } from "@bernouy/cms-gateway/source/connections";
export { owner, configuration };

export function connectionCrypto(db: Db) {
    return new EnvelopeSecretCrypto(
        new LocalKekRingProvider("test-kek", { "test-kek": Buffer.alloc(32, 7) }),
        new MongoDekRepository(db.collection("source_return_deks")),
    );
}
export function mongoConnections(db: Db, scope: SourceReturnConnectionOwner = owner, crypto = connectionCrypto(db)) {
    const storage = new MongoSourceReturnConnectionStorage(db, crypto, scope);
    return { crypto, storage, connections: new SourceReturnConnections({ owner: scope, storage }) };
}
