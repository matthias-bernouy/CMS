import type { Document } from "mongodb";
import { SOURCE_STATE_INTENT_BYTES } from "./intent";

const type = (field: string, value: string) => ({ $eq: [{ $type: `$${field}` }, value] });
const payloadBytes = { $cond: [type("canonicalJson", "string"), { $strLenBytes: "$canonicalJson" }, -1] };
const checksumBytes = { $cond: [type("digest", "string"), { $strLenBytes: "$digest" }, -1] };
/** Invalid stored metadata is projected as a bounded refusal marker, never hydrated or repaired. */
export const sourceStateIntentHeader: Document = {
    _id: 0,
    valid: {
        $and: [
            type("format", "string"),
            { $eq: ["$format", "ulvia-official-source-state-intent-record/v1"] },
            type("completed", "bool"),
            type("bytes", "int"),
            { $gte: ["$bytes", 1] },
            { $lte: ["$bytes", SOURCE_STATE_INTENT_BYTES] },
            { $eq: [payloadBytes, "$bytes"] },
            { $eq: [checksumBytes, 71] },
        ],
    },
    bytes: { $cond: [type("bytes", "int"), "$bytes", null] },
    digest: { $cond: [type("digest", "string"), { $substrBytes: ["$digest", 0, 72] }, null] },
    completed: { $cond: [type("completed", "bool"), "$completed", null] },
};
export const sourceStateIntentValid = sourceStateIntentHeader.valid;
export interface SourceStateIntentHeader {
    readonly valid: boolean;
    readonly bytes: number;
    readonly digest: string;
    readonly completed: boolean;
}
