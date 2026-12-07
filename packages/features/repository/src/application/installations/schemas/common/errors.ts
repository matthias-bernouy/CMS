import { z } from "zod";
import { contractString } from "@bernouy/ulvia-sdk";
import { repositoryFailureSchema } from "repository/application/schemas/repositoryFailure";
export const gatewayAuditAppendInvalidinputErrorSchema = z.strictObject({
    message: contractString({ minLength: 1, maxLength: 2048 }),
});

export const repositoryUnavailableErrorSchema = gatewayAuditAppendInvalidinputErrorSchema.extend({
    repositoryFailure: repositoryFailureSchema.optional(),
});
