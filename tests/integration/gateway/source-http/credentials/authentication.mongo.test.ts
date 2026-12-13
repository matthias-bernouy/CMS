import { beforeAll, afterAll, describe, expect, test } from "bun:test";
import { SourceCredentialAuthenticator } from "@bernouy/cms-gateway/source/credentials";
import { MongoSourceCredentialStore } from "@bernouy/cms-gateway/source/credentials/mongo";
import { signSourceInvocationToken } from "@bernouy/cms-gateway/source/protocol";
import type { SourceInvocationClaims } from "@bernouy/cms-gateway/source/protocol";
import { SOURCE_RUNTIME_REPORT_PATH } from "@bernouy/ulvia-sources/runtime";
import { createSourceHostResource, createSourceHostHandler } from "@bernouy/ulvia-provider/sources";
import { nativeHttpJourney, SECRET } from "../fixture";
import { credentialCrypto, RETURN_SECRET } from "./fixture";
import { contentMongo } from "../../../content/mongo";

describe.skipIf(process.env.ULVIA_RUN_SOURCES_MIGRATION_MONGO !== "1")(
    "native credential-backed Source HTTP host",
    () => {
        let mongo: Awaited<ReturnType<typeof contentMongo>>;
        beforeAll(async () => {
            mongo = await contentMongo();
        }, 30_000);
        afterAll(async () => {
            await mongo?.close();
        }, 30_000);

        test("actual encrypted keys authenticate reports and signed execution; reverse proof stays Source-only and revocations refuse without effects", async () => {
            const db = mongo.client.db(`source_auth_${crypto.randomUUID()}`);
            const f = await nativeHttpJourney();
            let server: ReturnType<typeof Bun.serve> | undefined;
            try {
                const reference = { ...f.scope, sourceId: f.pin.sourceId, installationId: f.row.installation.id };
                const {
                    format: _format,
                    approval: _approval,
                    status: _status,
                    createdAt: _created,
                    updatedAt: _updated,
                    ...fields
                } = f.row.installation;
                const now = new Date(f.nowSeconds() * 1000).toISOString();
                const current = await f.installations.reapprove(reference, f.row.revision, {
                    candidate: { ...fields, source: f.pin, gatewayCredentialRef: "${SOURCE_NATIVE_RETURN}" },
                    report: f.row.observation!.report,
                    preparedAt: now,
                    approvedBy: "administrator",
                });
                const store = new MongoSourceCredentialStore(db, credentialCrypto(db), () => now);
                await store.init();
                const forward = {
                    ...reference,
                    direction: "forward" as const,
                    credentialRef: current.installation.credentialRef,
                };
                const returning = {
                    ...reference,
                    direction: "return" as const,
                    credentialRef: current.installation.gatewayCredentialRef!,
                };
                await store.create({ identity: forward, secret: SECRET });
                await store.create({ identity: returning, secret: RETURN_SECRET });
                let active = true;
                const auth = new SourceCredentialAuthenticator({
                    credentials: store,
                    installations: f.installations,
                    active: async () => active,
                    nowSeconds: f.nowSeconds,
                });
                const resource = createSourceHostResource({
                    runtime: f.runtime,
                    scope: {
                        ...f.scope,
                        authorityId: current.installation.authorityId,
                        runtimeInstanceId: current.installation.runtimeInstanceId,
                        accountId: current.installation.accountId,
                    },
                    readReport: async () => current.observation!.report,
                });
                let opens = 0,
                    releases = 0;
                const lease = () => {
                    opens++;
                    return {
                        resource,
                        release: () => {
                            releases++;
                        },
                    };
                };
                const bearer = (request: Request) => {
                    const header = request.headers.get("authorization");
                    return header?.startsWith("Bearer ") ? header.slice(7) : "";
                };
                const handler = createSourceHostHandler({
                    authenticateInvocation: async (request) =>
                        (await auth.authenticateInvocation(bearer(request))) ? lease() : null,
                    authenticateReport: async (request) =>
                        (await auth.authenticateReport(bearer(request))) ? lease() : null,
                });
                server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: handler });
                const origin = `http://127.0.0.1:${server.port}`;
                const missing = await fetch(origin + SOURCE_RUNTIME_REPORT_PATH);
                expect(missing.status).toBe(401);
                await missing.body?.cancel();
                const report = await fetch(origin + SOURCE_RUNTIME_REPORT_PATH, {
                    headers: { authorization: `Bearer ${SECRET}` },
                });
                expect(report.status).toBe(200);
                expect(await report.json()).toEqual(current.observation!.report);
                const claims: SourceInvocationClaims = {
                    protocol: "ulvia-source-invocation/v1",
                    ...f.scope,
                    requestId: crypto.randomUUID(),
                    runtimeInstanceId: current.installation.runtimeInstanceId,
                    accountId: current.installation.accountId,
                    installationId: current.installation.id,
                    source: f.pin,
                    requested: f.pin,
                    authorityDigest: current.authorityDigest,
                    capabilityId: "notes.write",
                    binding: { id: "http", transport: "http" },
                    actor: { kind: "administrator", subjectId: "owned-authority-alias" },
                    issuedAt: f.nowSeconds(),
                    expiresAt: f.nowSeconds() + 30,
                };
                const write = async (value: SourceInvocationClaims = claims) => {
                    const response = await fetch(origin + "/notes", {
                        method: "POST",
                        headers: {
                            authorization: `Bearer ${signSourceInvocationToken(SECRET, value)}`,
                            "x-ulvia-request-id": value.requestId,
                            "content-type": "application/json",
                        },
                        body: JSON.stringify({ text: "after" }),
                    });
                    await response.body?.cancel();
                    return response.status;
                };
                expect(await write()).toBe(200);
                expect(f.state()).toEqual({ text: "after", writes: 1 });
                const before = opens;
                expect(await write({ ...claims, instanceId: "foreign-cms" })).toBe(401);
                expect(opens).toBe(before);
                expect(await auth.authenticateReturn(RETURN_SECRET)).toMatchObject({
                    actor: { kind: "source", source: f.pin, installationId: current.installation.id },
                });
                expect(await auth.authenticateReturn(SECRET)).toBeNull();
                active = false;
                expect(await write()).toBe(401);
                expect(await auth.authenticateReturn(RETURN_SECRET)).toBeNull();
                active = true;
                await store.revoke(forward, 1);
                expect(await write()).toBe(401);
                const deniedReport = await fetch(origin + SOURCE_RUNTIME_REPORT_PATH, {
                    headers: { authorization: `Bearer ${SECRET}` },
                });
                expect(deniedReport.status).toBe(401);
                await deniedReport.body?.cancel();
                expect(await auth.authenticateReturn(RETURN_SECRET)).not.toBeNull();
                await store.revoke(returning, 1);
                expect(await auth.authenticateReturn(RETURN_SECRET)).toBeNull();
                expect(f.state().writes).toBe(1);
                expect(releases).toBe(opens);
            } finally {
                await server?.stop(true);
                await f.close();
                await db.dropDatabase();
            }
        });
    },
);
