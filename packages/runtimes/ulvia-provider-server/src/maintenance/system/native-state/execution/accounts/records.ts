import type { Collection, Db, Document } from "mongodb";
import { accountEmailConfigurationSchema } from "@bernouy/auth/email-templates";
import type { AccountEmailConfiguration } from "@bernouy/auth/email-templates";

/** Refuse oversized records before transferring their payload. Neither read repairs malformed business state. */
export async function boundedAccountRecord(collection: Collection, id: string, format: string, keys: number) {
    const valid: Document = {
        $and: [
            { $lte: [{ $bsonSize: "$$ROOT" }, 16 * 1024] },
            { $eq: ["$format", format] },
            { $eq: [{ $size: { $objectToArray: "$$ROOT" } }, keys] },
        ],
    };
    const head = await collection.findOne({ _id: id } as Document, { projection: { _id: 0, valid }, maxTimeMS: 2000 });
    if (!head) {
        return null;
    }
    if (head.valid !== true) {
        throw new Error("SYSTEM_ACCOUNT_SOURCE_RECORD_CORRUPT");
    }
    const row = await collection.findOne({ _id: id, $expr: valid } as Document, { maxTimeMS: 2000 });
    if (!row) {
        throw new Error("SYSTEM_ACCOUNT_SOURCE_RECORD_CHANGED");
    }
    return row;
}

export function accountSourceRecords(db: Db) {
    const rows = db.collection("account_email_configuration_v1", {
        readPreference: "primary",
        readConcern: { level: "majority" },
        writeConcern: { w: "majority", j: true },
    });
    return {
        async read(): Promise<AccountEmailConfiguration | null> {
            const row = await boundedAccountRecord(rows, "configuration", "ulvia-account-email-configuration/v1", 5);
            if (!row) {
                return null;
            }
            const { _id: _id, format: _format, ...value } = row;
            return accountEmailConfigurationSchema.parse(value);
        },
        async replace(before: AccountEmailConfiguration, after: AccountEmailConfiguration) {
            const filter: Document = {
                _id: "configuration",
                format: "ulvia-account-email-configuration/v1",
                revision: before.revision,
            };
            for (const kind of ["emailVerification", "passwordReset"] as const) {
                for (const field of ["id", "version", "source"] as const) {
                    filter[`${kind}.${field}`] = before[kind][field];
                }
            }
            const result = await rows.updateOne(
                filter,
                { $set: accountEmailConfigurationSchema.parse(after) },
                { maxTimeMS: 2000 },
            );
            if (result.matchedCount !== 1) {
                throw new Error("SYSTEM_ACCOUNT_SOURCE_STATE_CHANGED");
            }
        },
    };
}
