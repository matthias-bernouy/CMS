import { SOURCE_DELEGATION_LIMITS as limits } from "../../core/records";

const integer = (field: string, maximum: number) => ({
    $and: [{ $gte: [field, 0] }, { $lte: [field, maximum] }, { $eq: [field, { $trunc: field }] }],
});
const validEntry = {
    $cond: [
        {
            $and: [
                ...["bytes", "calls", "usedBytes", "createdAt", "expiresAt"].map((name) => ({
                    $in: [{ $type: `$$entry.${name}` }, ["int", "long", "double"]],
                })),
                ...["hash", "requestId", "canonicalJson", "recordDigest"].map((name) => ({
                    $eq: [{ $type: `$$entry.${name}` }, "string"],
                })),
            ],
        },
        {
            $and: [
                integer("$$entry.bytes", limits.recordBytes),
                integer("$$entry.calls", limits.calls),
                integer("$$entry.usedBytes", limits.requestBytes),
                integer("$$entry.createdAt", 8_640_000_000_000_000),
                integer("$$entry.expiresAt", 8_640_000_000_000_000),
                { $gt: ["$$entry.expiresAt", "$$entry.createdAt"] },
                { $lte: [{ $subtract: ["$$entry.expiresAt", "$$entry.createdAt"] }, limits.lifetimeMs] },
                { $regexMatch: { input: "$$entry.hash", regex: "^sha256:[a-f0-9]{64}$" } },
                { $regexMatch: { input: "$$entry.recordDigest", regex: "^sha256:[a-f0-9]{64}$" } },
                { $regexMatch: { input: "$$entry.requestId", regex: "^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$" } },
                { $eq: [{ $strLenBytes: "$$entry.canonicalJson" }, "$$entry.bytes"] },
            ],
        },
        false,
    ],
};
const validBucket = {
    $cond: [
        { $and: [{ $isArray: "$entries" }, { $eq: [{ $type: "$expiresAt" }, "date"] }] },
        {
            $and: [
                { $eq: ["$count", { $size: "$entries" }] },
                { $lte: ["$count", limits.activeRoots] },
                { $eq: ["$bytes", { $sum: "$entries.bytes" }] },
                {
                    $eq: [
                        { $toLong: "$expiresAt" },
                        { $cond: [{ $eq: ["$count", 0] }, 0, { $max: "$entries.expiresAt" }] },
                    ],
                },
                { $eq: [{ $size: { $setUnion: ["$entries.hash", []] } }, { $size: "$entries" }] },
                { $allElementsTrue: { $map: { input: "$entries", as: "entry", in: validEntry } } },
            ],
        },
        false,
    ],
};

/** Server work is bounded by the 256-entry/4 MiB bucket; only small validated metadata is returned. */
export function sourceDelegationHeaderProjection(now?: number, hash?: string) {
    const cond = {
        $and: [
            ...(hash === undefined ? [] : [{ $eq: ["$$entry.hash", { $literal: hash }] }]),
            ...(now === undefined
                ? []
                : [{ $gt: ["$$entry.expiresAt", now] }, ...(hash ? [{ $lte: ["$$entry.createdAt", now] }] : [])]),
        ],
    };
    return {
        _id: 1,
        format: 1,
        instanceId: 1,
        siteId: 1,
        revision: 1,
        count: 1,
        bytes: 1,
        expiresAt: 1,
        summary: {
            $let: {
                vars: { valid: validBucket },
                in: {
                    valid: "$$valid",
                    liveCount: {
                        $cond: [
                            "$$valid",
                            {
                                $size: {
                                    $filter: {
                                        input: "$entries",
                                        as: "entry",
                                        cond: now === undefined ? true : { $gt: ["$$entry.expiresAt", now] },
                                    },
                                },
                            },
                            0,
                        ],
                    },
                    live: {
                        $cond: [
                            "$$valid",
                            {
                                $map: {
                                    input: { $filter: { input: "$entries", as: "entry", cond } },
                                    as: "entry",
                                    in: Object.fromEntries(
                                        [
                                            "hash",
                                            "requestId",
                                            "createdAt",
                                            "expiresAt",
                                            "bytes",
                                            "calls",
                                            "usedBytes",
                                            "recordDigest",
                                        ].map((name) => [name, `$$entry.${name}`]),
                                    ),
                                },
                            },
                            [],
                        ],
                    },
                },
            },
        },
    };
}
export function sourceDelegationBodyProjection(hash: string) {
    return {
        _id: 0,
        entries: {
            $map: {
                input: {
                    $filter: { input: "$entries", as: "entry", cond: { $eq: ["$$entry.hash", { $literal: hash }] } },
                },
                as: "entry",
                in: {
                    canonicalJson: "$$entry.canonicalJson",
                    recordDigest: "$$entry.recordDigest",
                    bytes: "$$entry.bytes",
                    hash: "$$entry.hash",
                    requestId: "$$entry.requestId",
                    createdAt: "$$entry.createdAt",
                    expiresAt: "$$entry.expiresAt",
                },
            },
        },
    };
}
export const sourceDelegationBucketIsValid = validBucket;
