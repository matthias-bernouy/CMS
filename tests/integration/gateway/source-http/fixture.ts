import { CatalogueSourceRouteResolver } from "@bernouy/cms-gateway/source";
import { SourceHttpTransport } from "@bernouy/cms-gateway/source/http";
import { NodeSourceHttpNetwork } from "@bernouy/cms-gateway/source/node";
import { signSourceInvocationToken, verifySourceInvocationToken } from "@bernouy/cms-gateway/source/protocol";
import { InMemorySourceCatalogue } from "@bernouy/repository/sources";
import {
    InMemorySourceInstallationStore,
    InMemorySourceSelectionStore,
    CatalogueSourceSelectionDependencies,
} from "@bernouy/repository/sources/runtime";
import { createSource } from "@bernouy/ulvia-sdk/runtime";
import { compileNotes } from "../../../../packages/platform/sdk/tests/sources/support";
import type { SourceHttpExchange } from "@bernouy/cms-gateway/source/http";

export const SECRET = "source-native-end-to-end-test-signing-secret";
export async function nativeHttpJourney() {
    let receive = async (_request: Request): Promise<Response> => new Response(null, { status: 503 });
    const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: (request) => receive(request) });
    try {
        const origin = `http://127.0.0.1:${server.port}`;
        const now = "2026-12-12T00:00:01Z";
        const nowSeconds = () => Date.parse(now) / 1000;
        const build = await compileNotes(origin);
        const sources = new InMemorySourceCatalogue();
        await sources.publish(build.source);
        const catalogue = {
            get: sources.get.bind(sources),
            isSelectable: async (id: string, version: string) => Boolean(await sources.get(id, version)),
        };
        const scope = { instanceId: "cms:native", siteId: "site:native" };
        const pin = {
            sourceId: build.source.release.sourceId,
            version: build.source.release.version,
            digest: build.source.digest,
        };
        const installations = new InMemorySourceInstallationStore(scope, catalogue, () => now);
        const row = await installations.approve({
            candidate: {
                ...scope,
                id: "retained-installation",
                authorityId: "example/retained-authority",
                source: pin,
                accountId: "remote-account",
                runtimeInstanceId: "runtime:separate-audience",
                endpoint: origin,
                configuration: {},
                credentialRef: "${SOURCE_NATIVE_TOKEN}",
            },
            report: {
                protocol: "ulvia-source-runtime/v1",
                source: pin,
                instanceId: "runtime:separate-audience",
                account: { id: "remote-account", label: "Owned test account" },
                build: { version: "1.0.0", digest: `sha256:${"a".repeat(64)}` },
                status: "ready",
            },
            preparedAt: now,
            approvedBy: "administrator",
        });
        const selections = new InMemorySourceSelectionStore(
            scope,
            new CatalogueSourceSelectionDependencies(catalogue, installations),
            () => now,
        );
        await selections.replace(scope, [{ ...scope, ...pin, installationId: row.installation.id }], 0, {
            default: "allow-selected",
            denied: [],
        });
        const resolver = new CatalogueSourceRouteResolver({
            scope,
            sources,
            installations,
            selections,
            now: () => now,
        });
        const route = (await resolver.resolve(scope, pin.sourceId))!;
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
