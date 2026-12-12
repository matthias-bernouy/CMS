import type { SourceDelegationEntry } from "../../interfaces/documents";
import { SOURCE_DELEGATION_LIMITS as limits } from "../../core/records";

export function rootAdmission(now: number, hash: string) {
    const live = { $filter: { input: "$entries", as: "entry", cond: { $gt: ["$$entry.expiresAt", now] } } };
    return {
        $let: {
            vars: { live },
            in: {
                $and: [
                    { $lt: [{ $size: "$$live" }, limits.activeRoots] },
                    {
                        $not: [
                            {
                                $in: [
                                    { $literal: hash },
                                    { $map: { input: "$$live", as: "entry", in: "$$entry.hash" } },
                                ],
                            },
                        ],
                    },
                ],
            },
        },
    };
}
const metadataStage = {
    $set: {
        count: { $size: "$entries" },
        bytes: { $sum: "$entries.bytes" },
        expiresAt: {
            $toDate: { $toLong: { $cond: [{ $eq: [{ $size: "$entries" }, 0] }, 0, { $max: "$entries.expiresAt" }] } },
        },
        revision: { $add: ["$revision", 1] },
    },
};
export function appendDelegationRoot(now: number, entry: SourceDelegationEntry) {
    return [
        {
            $set: {
                entries: {
                    $concatArrays: [
                        { $filter: { input: "$entries", as: "entry", cond: { $gt: ["$$entry.expiresAt", now] } } },
                        { $literal: [entry] },
                    ],
                },
            },
        },
        metadataStage,
    ];
}
export function closeDelegationRoot(hash: string, requestId: string) {
    return [
        {
            $set: {
                entries: {
                    $filter: {
                        input: "$entries",
                        as: "entry",
                        cond: {
                            $not: [
                                {
                                    $and: [
                                        { $eq: ["$$entry.hash", { $literal: hash }] },
                                        { $eq: ["$$entry.requestId", { $literal: requestId }] },
                                    ],
                                },
                            ],
                        },
                    },
                },
            },
        },
        metadataStage,
    ];
}
