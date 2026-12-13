import type { Db } from "mongodb";
import { createNativeSourceGateway } from "../../../../packages/runtimes/ulvia-provider-server/src/runtime/gateway/native/sources";
import { MongoSourceCredentialStore } from "@bernouy/cms-gateway/source/credentials/mongo";
import { createSource } from "@bernouy/ulvia-sdk/runtime";
import { createSourceHostResource, createSourceHostHandler } from "@bernouy/ulvia-provider/sources";
import type { SourceHostResource } from "@bernouy/ulvia-provider/sources";
import { credentialCrypto } from "../source-http/credentials/fixture";
import { nativeRuntimeDefinitions, runtimeScope, runtimeClock } from "./definitions";

export async function nativeRuntimeFixture(db: Db) {
    let receive = async (_request: Request): Promise<Response> => new Response(null, { status: 503 });
    const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: (request) => receive(request) });
    const state: {
        active: boolean;
        browser: { enabled: boolean; administrator: boolean; revision: number };
        writes: number;
        text: string;
        probes: number;
        afterDns?: () => Promise<void>;
    } = {
        active: true,
        browser: { enabled: true, administrator: true, revision: 1 },
        writes: 0,
        text: "before",
        probes: 0,
    };
    const origin = `http://127.0.0.1:${server.port}`;
    const credentials = new MongoSourceCredentialStore(db, credentialCrypto(db), runtimeClock);
    try {
        await credentials.init();
        const options = {
            db,
            scope: runtimeScope,
            credentials,
            active: async () => state.active,
            clock: runtimeClock,
            network: {
                allowPrivateAddresses: true,
                resolveAddresses: async () => {
                    state.probes++;
                    await state.afterDns?.();
                    return [{ address: "127.0.0.1", family: 4 as const }];
                },
            },
        };
        let gateway = await createNativeSourceGateway(options);
        const builds = await nativeRuntimeDefinitions(origin);
        const resources = new Map<string, SourceHostResource>();
        const keys = new Map<
            string,
            {
                forward: string;
                returning: string;
                reference: { instanceId: string; siteId: string; sourceId: string; installationId: string };
                credentialRef: string;
                gatewayCredentialRef: string;
            }
        >();
        for (const [index, build] of builds.entries()) {
            await gateway.sources.publish(build.source);
            const pin = {
                sourceId: build.source.release.sourceId,
                version: build.source.release.version,
                digest: build.source.digest,
            };
            const reference = { ...runtimeScope, sourceId: pin.sourceId, installationId: "retained-installation" };
            const forward = `source-runtime-forward-secret-${index}-minimum32`,
                returning = `source-runtime-return-secret-${index}-minimum32`;
            const credentialRef = `\${SOURCE_FORWARD_${index}}`,
                gatewayCredentialRef = `\${SOURCE_RETURN_${index}}`;
            const report = {
                protocol: "ulvia-source-runtime/v1",
                source: pin,
                instanceId: `runtime:source-${index}`,
                account: { id: "account", label: "Owned test account" },
                build: { version: "1.0.0", digest: `sha256:${"a".repeat(64)}` },
                status: "ready",
            };
            const row = await gateway.installations.approve({
                candidate: {
                    ...runtimeScope,
                    id: reference.installationId,
                    authorityId: "ulvia/primary-provider",
                    source: pin,
                    runtimeInstanceId: report.instanceId,
                    accountId: report.account.id,
                    endpoint: origin,
                    credentialRef,
                    gatewayCredentialRef,
                    configuration: {},
                },
                report,
                preparedAt: runtimeClock(),
                approvedBy: "administrator",
            });
            for (const [direction, ref, secret] of [
                ["forward", credentialRef, forward],
                ["return", gatewayCredentialRef, returning],
            ] as const) {
                await credentials.create({ identity: { ...reference, direction, credentialRef: ref }, secret });
            }
            keys.set(pin.sourceId, { reference, forward, returning, credentialRef, gatewayCredentialRef });
            const scope = {
                ...runtimeScope,
                authorityId: row.installation.authorityId,
                accountId: row.installation.accountId,
                runtimeInstanceId: row.installation.runtimeInstanceId,
            };
            const services = {
                browser: state.browser,
                notes: {
                    read: () => state.text,
                    write: (text: string) => {
                        state.writes++;
                        state.text = text;
                    },
                },
            };
            const runtime = await createSource(build, services, {
                scope,
                installations: gateway.installations,
                nowSeconds: () => Date.parse(runtimeClock()) / 1000,
                authenticate: async (request) =>
                    (
                        await gateway.authentication.authenticateInvocation(
                            request.headers.get("authorization")!.slice(7),
                        )
                    )?.claims ?? null,
                authorize: async ({ capability, claims }) =>
                    state.active &&
                    (capability.access === "public" ||
                        claims.actor.kind === "administrator" ||
                        claims.actor.kind === "source" ||
                        (claims.actor.kind === "system" &&
                            claims.actor.serviceId === "cms-gateway" &&
                            pin.sourceId === "ulvia/cms.access" &&
                            capability.id === "inspect-actor")),
            });
            resources.set(pin.sourceId, createSourceHostResource({ runtime, scope, readReport: async () => report }));
        }
        await gateway.selections.replace(
            runtimeScope,
            builds.map(({ source }) => ({
                ...runtimeScope,
                sourceId: source.release.sourceId,
                version: source.release.version,
                digest: source.digest,
                installationId: "retained-installation",
            })),
            0,
            { default: "allow-selected", denied: [] },
        );
        receive = createSourceHostHandler({
            authenticateInvocation: async (request) => {
                const proof = await gateway.authentication.authenticateInvocation(
                    request.headers.get("authorization")?.slice(7) ?? "",
                );
                const resource = proof ? resources.get(proof.credential.identity.sourceId) : undefined;
                return resource ? { resource, release() {} } : null;
            },
            authenticateReport: async (request) => {
                const proof = await gateway.authentication.authenticateReport(
                    request.headers.get("authorization")?.slice(7) ?? "",
                );
                const resource = proof ? resources.get(proof.identity.sourceId) : undefined;
                return resource ? { resource, release() {} } : null;
            },
        });
        return {
            db,
            scope: runtimeScope,
            state,
            keys,
            credentials,
            gateway: () => gateway,
            reopen: async () => {
                gateway = await createNativeSourceGateway(options);
            },
            close: () => server.stop(true),
        };
    } catch (error) {
        await server.stop(true);
        throw error;
    }
}
