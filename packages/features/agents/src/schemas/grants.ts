import { z, contractString } from "@bernouy/ulvia-sdk";
const name = contractString({ minLength: 1, maxLength: 193 });
export const taskGrants = z
    .array(
        z.strictObject({
            contractId: name,
            capabilityId: name,
            allowedInputKeys: z.array(name).max(32),
            inputEqualsJson: contractString({ minLength: 2, maxLength: 8192 }),
        }),
    )
    .max(32);
