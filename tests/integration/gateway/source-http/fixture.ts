import { nativeExecutionState } from "./state";
import { SourceHttpTransport } from "@bernouy/cms-gateway/source/http";
import { NodeSourceHttpNetwork } from "@bernouy/cms-gateway/source/node";
import { signSourceInvocationToken, verifySourceInvocationToken } from "@bernouy/cms-gateway/source/protocol";
import { createSource } from "@bernouy/ulvia-sdk/runtime";
import { compileNotes } from "../../../../packages/platform/sdk/tests/sources/support";
import type { SourceHttpExchange } from "@bernouy/cms-gateway/source/http";

export const SECRET = "source-native-end-to-end-test-signing-secret";
export async function nativeHttpJourney() {
    let receive = async (_request: Request): Promise<Response> => new Response(null, { status: 503 });
    const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: (request) => receive(request) });
    try {
        const origin = `http://127.0.0.1:${server.port}`;
        const build = await compileNotes(origin);
        const { scope, pin, installations, row, selections, resolver, route, nowSeconds } = await nativeExecutionState(
            build.source,
            origin,
        );
        const hooks: { afterDns?: () => Promise<void>; allow: boolean; lastExchange?: SourceHttpExchange } = {
            allow: true,
        };
        let text = "before";
        let writes = 0;
        receive = (
            await createSource(
                build,
                {
                    notes: {
                        read: () => text,
                        write: (value) => {
                            text = value;
                            writes++;
                        },
                    },
                },
                {
                    scope: {
                        ...scope,
                        authorityId: row.installation.authorityId,
                        runtimeInstanceId: row.installation.runtimeInstanceId,
                        accountId: row.installation.accountId,
                    },
                    installations,
                    nowSeconds,
                    authenticate: async (request) =>
                        verifySourceInvocationToken(
                            request.headers.get("authorization")!.slice(7),
                            SECRET,
                            nowSeconds(),
                        ),
                    authorize: async ({ capability, claims }) =>
                        hooks.allow && (capability.access === "public" || claims.actor.kind === "administrator"),
                },
            )
        ).fetch;
        const transport = new SourceHttpTransport({
            nowSeconds,
            network: new NodeSourceHttpNetwork({
                nowSeconds,
                resolveAddresses: async () => {
                    await hooks.afterDns?.();
                    return [{ address: "127.0.0.1", family: 4 }];
                },
                authorize: async (request) => {
                    hooks.lastExchange = request;
                    if (!(await resolver.isCurrent(route))) {
                        throw new Error("Source approval changed before dispatch");
                    }
                    return { token: signSourceInvocationToken(SECRET, request.claims) };
                },
            }),
        });
        return {
            origin,
            scope,
            route,
            row,
            pin,
            installations,
            selections,
            resolver,
            transport,
            hooks,
            nowSeconds,
            state: () => ({ text, writes }),
            close: () => server.stop(true),
        };
    } catch (error) {
        await server.stop(true);
        throw error;
    }
}
