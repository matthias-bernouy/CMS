import { UlviaClientError } from "@bernouy/ulvia-client";

export async function publicationRefusal(operation: Promise<unknown>) {
    try {
        await operation;
    } catch (error) {
        if (
            error instanceof UlviaClientError &&
            error.output &&
            typeof error.output === "object" &&
            !Array.isArray(error.output)
        ) {
            return { code: error.code, status: error.status, output: error.output as Record<string, unknown> };
        }
        throw error;
    }
    throw new Error("Expected a structured publication refusal");
}
