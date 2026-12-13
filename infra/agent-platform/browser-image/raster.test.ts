import { expect, test } from "bun:test";
import { normalizeRaster } from "./raster.mjs";
test("raster decoding blocks network and closes its isolated context after success or a pixel refusal", async () => {
    for (const refused of [false, true]) {
        let closed = 0,
            blocked = 0;
        const context = {
            route: async (pattern: string, handler: (route: { abort(): Promise<void> }) => Promise<void>) => {
                expect(pattern).toBe("**/*");
                await handler({
                    abort: async () => {
                        blocked++;
                    },
                });
            },
            newPage: async () => ({
                evaluate: async () =>
                    refused ? { refused: "PIXELS" } : { base64: Buffer.from([1, 2, 3]).toString("base64") },
            }),
            close: async () => {
                closed++;
            },
        };
        const browser = {
            newContext: async (options: unknown) => {
                expect(options).toEqual({ serviceWorkers: "block", acceptDownloads: false });
                return context;
            },
        };
        const promise = normalizeRaster(browser, new Uint8Array([0]), "image/jpeg", 1440, AbortSignal.timeout(1000));
        if (refused) {
            await expect(promise).rejects.toMatchObject({ code: "PIXELS" });
        } else {
            expect((await promise).bytes).toEqual(Buffer.from([1, 2, 3]));
        }
        expect(closed).toBe(1);
        expect(blocked).toBe(1);
    }
});
test("cancellation closes a pending decode context and pre-aborted input never starts Chromium work", async () => {
    const controller = new AbortController(),
        entered = Promise.withResolvers<void>(),
        decode = Promise.withResolvers<never>();
    let created = 0,
        closed = 0;
    const browser = {
        newContext: async () => {
            created++;
            return {
                route: async () => {},
                newPage: async () => ({
                    evaluate: async () => {
                        entered.resolve();
                        return decode.promise;
                    },
                }),
                close: async () => {
                    closed++;
                    decode.reject(new Error("Context closed"));
                },
            };
        },
    };
    const result = normalizeRaster(browser, new Uint8Array([0]), "image/jpeg", 1440, controller.signal);
    await entered.promise;
    controller.abort();
    await expect(result).rejects.toThrow("Context closed");
    expect(closed).toBeGreaterThanOrEqual(1);
    expect(created).toBe(1);
    await expect(
        normalizeRaster(browser, new Uint8Array([0]), "image/jpeg", 1440, controller.signal),
    ).rejects.toThrow();
    expect(created).toBe(1);
});
