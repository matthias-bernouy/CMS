/** Project lengths/types without transferring an encrypted body or unrelated stored fields. */
function binaryBytes(path: string) {
    return { $cond: [{ $eq: [{ $type: path }, "binData"] }, { $binarySize: path }, -1] };
}
export const returnHeaderProjection = {
    _id: 1,
    format: 1,
    scope: 1,
    key: 1,
    revision: 1,
    valueHash: 1,
    bytes: 1,
    cipherBytes: binaryBytes("$payload.ciphertext"),
    ivBytes: binaryBytes("$payload.iv"),
};
export function returnBodyPredicate(bytes: number) {
    return {
        $and: [
            { $in: [{ $type: "$revision" }, ["int", "long", "double"]] },
            { $in: [{ $type: "$bytes" }, ["int", "long", "double"]] },
            { $eq: [binaryBytes("$payload.ciphertext"), bytes + 16] },
            { $eq: [binaryBytes("$payload.iv"), 12] },
        ],
    };
}
