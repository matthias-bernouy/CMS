import { ReleaseValidationError } from "../../protocol/errors";
import { expectRecord, expectString, rejectUnknownKeys } from "../../protocol/values";

/** A transport exposure can be retired independently from its stable domain operation. */
export function parseBindingRetirement(value: unknown, path: string) {
    if (value === undefined) {
        return {};
    }
    const record = expectRecord(value, path, "invalid_binding");
    rejectUnknownKeys(record, ["retirement", "reason"], path, "invalid_binding");
    const reason = expectString(record.reason, `${path}.reason`, "invalid_binding", 1024);
    if (record.retirement !== true || !reason.trim()) {
        throw new ReleaseValidationError(
            "invalid_binding",
            "binding retirement requires true and a nonblank reason",
            path,
        );
    }
    return { deprecation: { retirement: true as const, reason } };
}
