function string(path: string, maximum: number) {
    return {
        $cond: [
            { $eq: [{ $type: path }, "string"] },
            { $cond: [{ $lte: [{ $strLenBytes: path }, maximum] }, path, "$$REMOVE"] },
            "$$REMOVE",
        ],
    };
}
function number(path: string) {
    return { $cond: [{ $in: [{ $type: path }, ["int", "long", "double"]] }, path, "$$REMOVE"] };
}
function binaryBytes(path: string) {
    return { $cond: [{ $eq: [{ $type: path }, "binData"] }, { $binarySize: path }, -1] };
}
/** Bound every projected known field before it crosses the wire; unrelated stored fields are never loaded. */
export const credentialHeaderProjection = {
    _id: string("$_id", 64),
    format: string("$format", 64),
    identity: {
        instanceId: string("$identity.instanceId", 128),
        siteId: string("$identity.siteId", 128),
        sourceId: string("$identity.sourceId", 193),
        installationId: string("$identity.installationId", 128),
        direction: string("$identity.direction", 7),
        credentialRef: string("$identity.credentialRef", 131),
    },
    revision: number("$revision"),
    status: string("$status", 7),
    keyId: string("$keyId", 71),
    fingerprint: string("$fingerprint", 71),
    createdAt: string("$createdAt", 32),
    updatedAt: string("$updatedAt", 32),
    bytes: number("$bytes"),
    cipherBytes: binaryBytes("$payload.ciphertext"),
    ivBytes: binaryBytes("$payload.iv"),
    payloadPresent: { $ne: [{ $type: "$payload" }, "missing"] },
};
export function credentialBodyPredicate(bytes: number) {
    return {
        $and: [
            { $in: [{ $type: "$revision" }, ["int", "long", "double"]] },
            { $in: [{ $type: "$bytes" }, ["int", "long", "double"]] },
            { $eq: [binaryBytes("$payload.ciphertext"), bytes + 16] },
            { $eq: [binaryBytes("$payload.iv"), 12] },
        ],
    };
}
