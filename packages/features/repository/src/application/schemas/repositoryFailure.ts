import { z } from "zod";
import { contractString } from "@bernouy/ulvia-sdk";

/** Safe dependency facts, independent of the selected contract's existing error code. */
export const repositoryFailureSchema = z
    .strictObject({
        reason: contractString({ enum: ["http", "timeout", "network", "cancelled", "busy"], maxLength: 16 }),
        phase: contractString({ minLength: 1, maxLength: 64 }),
        status: z.int().min(100).max(599).optional(),
        durationMs: z.int().min(0).max(9007199254740991).optional(),
        origin: contractString({ minLength: 1, maxLength: 2048 }).optional(),
    })
    .readonly();
