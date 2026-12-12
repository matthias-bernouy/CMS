import { describe, expect, test } from "bun:test";
import { compileHttpBinding } from "@bernouy/ulvia-sources/language/bindings";
import {
    capability,
    objectSchema,
    stringSchema,
} from "../../../../../platform/sources/tests/language/support/fixtures";

describe("HTTP response binding compilation", () => {
    test("sorts successful statuses into an immutable plan", () => {
        const compiled = compileHttpBinding(
            capability({
                bindings: [
                    {
                        id: "http",
                        transport: "http",
                        method: "POST",
                        path: "/v1/messages",
                        input: { body: true },
                        response: { successStatuses: [201, 200], contentTypes: ["application/json"] },
                    },
                ],
            }),
        );

        expect(compiled.response.kind).toBe("result");
        expect(compiled.response.successStatuses).toEqual([200, 201]);
        expect(compiled.response.errorStatuses).toEqual({ INVALID_RECIPIENT: 422 });
        expect(Object.isFrozen(compiled.response.successStatuses)).toBe(true);
    });

    test("rejects non-success statuses and ambiguous JSON media types", () => {
        expect(() =>
            compileHttpBinding(
                capability({
                    bindings: [
                        {
                            id: "http",
                            transport: "http",
                            method: "POST",
                            path: "/v1/messages",
                            input: { body: true },
                            response: { successStatuses: [400], contentTypes: ["application/json"] },
                        },
                    ],
                }),
            ),
        ).toThrow("must be 2xx");
        expect(() =>
            compileHttpBinding(
                capability({
                    bindings: [
                        {
                            id: "http",
                            transport: "http",
                            method: "POST",
                            path: "/v1/messages",
                            input: { body: true },
                            response: { successStatuses: [200], contentTypes: ["application/problem+json"] },
                        },
                    ],
                }),
            ),
        ).toThrow("only application/json");
    });

    test("keeps binary response content types provider-defined", () => {
        const binary = {
            type: "binary",
            maxBytes: 1024,
        };
        const compiled = compileHttpBinding(
            capability({
                output: binary,
                bindings: [
                    {
                        id: "http",
                        transport: "http",
                        method: "POST",
                        path: "/v1/messages",
                        input: { body: true },
                        response: { successStatuses: [200], contentTypes: [] },
                    },
                ],
            }),
        );
        expect(compiled.response.contentTypes).toEqual([]);
    });

    test("rejects nullable binary response outputs", () => {
        expect(() =>
            compileHttpBinding(
                capability({
                    output: {
                        type: "binary",
                        nullable: true,
                        maxBytes: 1024,
                    },
                    bindings: [
                        {
                            id: "http",
                            transport: "http",
                            method: "POST",
                            path: "/v1/messages",
                            input: { body: true },
                            response: { successStatuses: [200], contentTypes: ["application/pdf"] },
                        },
                    ],
                }),
            ),
        ).toThrow("binary response outputs must be non-nullable");
    });

    test("rejects response content metadata on bodyless statuses", () => {
        expect(() =>
            compileHttpBinding(
                capability({
                    output: { type: "null" },
                    bindings: [
                        {
                            id: "http",
                            transport: "http",
                            method: "POST",
                            path: "/v1/messages",
                            input: { body: true },
                            response: { successStatuses: [204], contentTypes: ["application/json"] },
                        },
                    ],
                }),
            ),
        ).toThrow("cannot declare a response content type");
    });

    test("rejects binary values nested inside a JSON response", () => {
        expect(() =>
            compileHttpBinding(
                capability({
                    output: objectSchema(
                        {
                            name: stringSchema(100),
                            attachment: {
                                type: "binary",
                                maxBytes: 1024,
                            },
                        },
                        ["name", "attachment"],
                    ),
                }),
            ),
        ).toThrow("explicit transport encoding");
    });
});
