import { expect, test } from "bun:test";
import { capabilitiesFor, contractString, defineFeature, implementFeature, z } from "@bernouy/ulvia-sdk";
import { admitContractRelease } from "@bernouy/ulvia-sources/language";
import { compileImplementations } from "@bernouy/ulvia-sdk/build";
import { loadCompatibleImplementation } from "@bernouy/ulvia-sdk/provider";
import type { Services } from "./fixture";
import { mounted } from "./fixture";

async function fixture() {
    const read = capabilitiesFor<Services>()({
        id: "read",
        access: "admin",
        behavior: { effect: "query", execution: "sync", sensitive: false },
        input: z.strictObject({ id: contractString({ maxLength: 128 }) }),
        output: contractString({ maxLength: 128 }),
        errors: {
            DENIED: {
                retryable: false,
                output: z.strictObject({
                    message: contractString({ maxLength: 128 }),
                    detail: contractString({ maxLength: 128 }).optional(),
                }),
            },
        },
        bindings: [
            {
                id: "http",
                transport: "http",
                method: "QUERY",
                path: "/read",
                input: { body: true },
                response: {
                    successStatuses: [200],
                    contentTypes: ["application/json"],
                    errorStatuses: { DENIED: 403 },
                },
            },
        ],
        execute: ({ fail }) => {
            throw fail("DENIED", { message: "Denied", detail: "New diagnostic" }, { cause: new Error("private") });
        },
    });
    const build = await compileImplementations([
        implementFeature(
            defineFeature({
                contractId: "example/artifact",
                publisherId: "example",
                name: "Errors",
                version: "1.0.0",
                capabilities: [read],
            }),
        ),
    ]);
    const release = structuredClone(build.contracts[0]!.release);
    const error = release.capabilities[0]!.errors[0]!;
    error.output = {
        type: "object",
        properties: { message: { type: "string", maxLength: 128 } },
        required: ["message"],
    };
    return { build, release, source: build.implementations[0]! };
}

test("retained errors project declared additions after validating original and formatted outputs", async () => {
    const { build, release, source } = await fixture();
    const retained = await loadCompatibleImplementation(build, source, await admitContractRelease(release));
    const services = { allowed: async () => true, read: async () => "unused" };
    await expect(mounted(retained, services)()).rejects.toMatchObject({
        code: "DENIED",
        output: { message: "Denied" },
    });
    await expect(mounted(build, services)()).rejects.toMatchObject({
        output: { message: "Denied", detail: "New diagnostic" },
    });
    await expect(
        mounted(retained, services, {
            formatCapabilityFailure: () => ({
                output: { message: "Formatted", detail: "Kept only in current schema" },
            }),
        })(),
    ).rejects.toMatchObject({ output: { message: "Formatted" } });
    await expect(
        mounted(retained, services, {
            formatCapabilityFailure: () => ({ output: { message: "Formatted", undeclared: "private" } }),
        })(),
    ).rejects.toThrow();
});

test("retention refuses narrower error bounds and changed retry policy", async () => {
    const { build, release, source } = await fixture();
    release.capabilities[0]!.errors[0]!.retryable = true;
    await expect(loadCompatibleImplementation(build, source, await admitContractRelease(release))).rejects.toThrow(
        "differs",
    );
    release.capabilities[0]!.errors[0]!.retryable = false;
    release.capabilities[0]!.errors[0]!.output = {
        type: "object",
        properties: { message: { type: "string", maxLength: 4 } },
        required: ["message"],
    };
    await expect(loadCompatibleImplementation(build, source, await admitContractRelease(release))).rejects.toThrow(
        "differs",
    );
});
