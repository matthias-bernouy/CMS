import { expect, test } from "bun:test";
import { retainResponseResource } from "@bernouy/http-runner";

for (const mode of ["cancel", "abort", "already-aborted"] as const) {
    test(`response leases release on ${mode} even when the upstream cancellation hook never settles`, async () => {
        let releases = 0;
        let cancellations = 0;
        const upstream = new ReadableStream<Uint8Array>({
            cancel: () => {
                cancellations++;
                return new Promise<void>(() => {});
            },
        });
        const abort = new AbortController();
        if (mode === "already-aborted") {
            abort.abort();
        }
        const response = retainResponseResource(
            new Response(upstream),
            () => {
                releases++;
            },
            abort.signal,
        );
        if (mode === "cancel") {
            const cancelled = response.body!.cancel().then(() => true);
            expect(await Promise.race([cancelled, Bun.sleep(100).then(() => false)])).toBe(true);
        } else {
            const reader = response.body!.getReader();
            const reading = reader.read();
            abort.abort();
            await expect(reading).rejects.toThrow();
            reader.releaseLock();
        }
        expect(cancellations).toBe(1);
        expect(releases).toBe(1);
        expect(upstream.locked).toBe(false);
    });
}
