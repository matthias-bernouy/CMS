import { z } from "@bernouy/ulvia-sdk";
import { text } from "../schemas/public";
export const errors = Object.fromEntries(
    ["INVALID_INPUT", "FORBIDDEN", "NOT_FOUND", "REVISION_CONFLICT", "BUSY", "QUOTA_EXCEEDED", "CORE_UNAVAILABLE"].map(
        (code) => [
            code,
            { retryable: ["BUSY", "CORE_UNAVAILABLE"].includes(code), output: z.strictObject({ message: text(2048) }) },
        ],
    ),
);
export const binding = (name: string, command: boolean) => [
    {
        id: "http",
        transport: "http" as const,
        method: command ? ("POST" as const) : ("QUERY" as const),
        path: `/agents/${name.replaceAll(".", "/")}`,
        input: { body: true as const },
        response: {
            successStatuses: [200],
            contentTypes: ["application/json"],
            errorStatuses: {
                INVALID_INPUT: 422,
                FORBIDDEN: 403,
                NOT_FOUND: 404,
                REVISION_CONFLICT: 409,
                BUSY: 409,
                QUOTA_EXCEEDED: 429,
                CORE_UNAVAILABLE: 503,
            },
        },
    },
];
