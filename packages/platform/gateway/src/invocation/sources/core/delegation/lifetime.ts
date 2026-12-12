import type { SourceGatewayOptions } from "../interfaces/ports";
import type { SourceDelegationLease } from "cms-gateway/access/sources/interfaces/authority";

/** Bound cleanup latency; the persisted lease's short expiry remains the failure/restart fallback. */
export function sourceDelegationCloser(options: SourceGatewayOptions, lease: SourceDelegationLease, requestId: string) {
    let completion: Promise<void> | undefined;
    return () =>
        (completion ??= (async () => {
            let timer: ReturnType<typeof setTimeout> | undefined;
            try {
                await Promise.race([
                    Promise.resolve()
                        .then(() => options.delegations!.close({ ...options.scope, ticket: lease.ticket, requestId }))
                        .catch(() => undefined),
                    new Promise<void>((resolve) => {
                        timer = setTimeout(resolve, 1000);
                    }),
                ]);
            } finally {
                if (timer !== undefined) {
                    clearTimeout(timer);
                }
            }
        })());
}
/** Hold the root through a binary result, releasing the reader before awaiting bounded ledger cleanup. */
export function sourceDelegationResultStream(
    stream: ReadableStream<Uint8Array>,
    close: () => Promise<void>,
): ReadableStream<Uint8Array> {
    const reader = stream.getReader();
    let finished = false;
    const finish = (cancel = false, reason?: unknown) => {
        if (!finished) {
            finished = true;
            if (cancel) {
                void reader.cancel(reason).catch(() => undefined);
            }
            reader.releaseLock();
        }
        return close();
    };
    return new ReadableStream({
        async pull(controller) {
            if (finished) {
                return;
            }
            try {
                const next = await reader.read();
                if (finished) {
                    return;
                }
                if (next.done) {
                    await finish();
                    controller.close();
                } else {
                    controller.enqueue(next.value);
                }
            } catch (error) {
                if (!finished) {
                    await finish(true, error);
                    controller.error(error);
                }
            }
        },
        async cancel(reason) {
            await finish(true, reason);
        },
    });
}
