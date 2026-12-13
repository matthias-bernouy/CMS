import { expect, test } from "bun:test";
import { MongoAccountEmailConfigurationStore } from "@bernouy/auth/mongo";
import { MongoAdministratorGrantStore } from "@bernouy/cms-gateway/access/mongo";
import { instanceDatabaseName } from "../../../../packages/runtimes/ulvia-provider-server/src/runtime/stores/storageRoots";
import { createSourceMachineCaller } from "../../../../packages/runtimes/ulvia-provider-server/src/runtime/gateway/native/sources/caller/machine";
import { contentMongo } from "../../content/mongo";
import { ordinarySourceHostFixture } from "./fixture";

const integration = process.env.ULVIA_RUN_SOURCES_MIGRATION_MONGO === "1" ? test : test.skip;
integration(
    "ordinary native Access keeps migrated template associations and uses real Source machine grants for Templates and Emailer",
    async () => {
        const mongo = await contentMongo();
        let closeFixture: (() => Promise<void>) | undefined;
        try {
            const f = await ordinarySourceHostFixture(mongo.url);
            closeFixture = f.close;
            const scope = { instanceId: f.instance.id, siteId: "default" };
            const db = mongo.client.db(instanceDatabaseName(f.instance.storageKey));
            const records = new MongoAccountEmailConfigurationStore(db);
            const migrated = (await records.read())!;
            const [administrator] = await new MongoAdministratorGrantStore(db).list();
            const lease = await f.nativeHost().sourceGateway(f.instance);
            try {
                const invoke = (capabilityId: string, input: unknown, anonymous = false) =>
                    lease.resource.invoker.invoke({
                        ...scope,
                        sourceId: "ulvia/cms.access",
                        capabilityId,
                        input,
                        actor: anonymous ? { kind: "anonymous" } : { kind: "administrator", subjectId: administrator! },
                    });
                expect(await invoke("get-email-configuration", {})).toMatchObject({
                    kind: "success",
                    output: {
                        ...migrated,
                        selectedSource: migrated.emailVerification.source,
                    },
                });
                const before = f.sourceRequests.filter((path) => path === "/email-templates/get-version").length;
                expect(
                    await invoke("update-email-configuration", {
                        expectedRevision: migrated.revision,
                        emailVerification: migrated.emailVerification,
                        passwordReset: migrated.passwordReset,
                    }),
                ).toMatchObject({ kind: "success", output: { revision: migrated.revision + 1 } });
                expect(f.sourceRequests.filter((path) => path === "/email-templates/get-version").length).toBe(
                    before + 2,
                );
                expect(
                    await invoke(
                        "signup",
                        { email: "native-visitor@example.test", password: "native-visitor-password" },
                        true,
                    ),
                ).toMatchObject({ kind: "success", output: { accepted: true } });
                const access = (await lease.resource.routes.resolve(scope, "ulvia/cms.access"))!;
                const installed = access.installation.installation;
                const machine = createSourceMachineCaller({
                    scope,
                    source: installed.approval.source,
                    routes: lease.resource.routes,
                    invoker: lease.resource.invoker,
                    credentials: f.sourceCredentials,
                    receiver: {
                        authorityId: installed.authorityId,
                        accountId: installed.accountId,
                        runtimeInstanceId: installed.runtimeInstanceId,
                        endpoint: installed.endpoint,
                    },
                });
                const key = crypto.randomUUID();
                const send = () =>
                    machine.invoke(
                        "ulvia/cms.emailer",
                        "emailer.send",
                        {
                            toEmail: "native-visitor@example.test",
                            subject: "Native fixture",
                            text: "No SMTP delivery is configured.",
                        },
                        { authority: "source", idempotencyKey: key },
                    );
                expect(await send()).toMatchObject({ kind: "declared-error", errorCode: "EMAIL_DISABLED" });
                const receipts = await db.collection("ulvia_provider_keyed_receipts").countDocuments();
                const outcomes = await db
                    .collection("ulvia_provider_keyed_receipts")
                    .find({}, { projection: { _id: 0, outcome: 1 } })
                    .limit(16)
                    .toArray();
                expect(outcomes.some(({ outcome }) => outcome?.code === "EMAIL_DISABLED")).toBe(true);
                for (const { outcome } of outcomes) {
                    if (outcome?.kind === "error") {
                        expect(Object.keys(outcome).sort()).toEqual(["code", "kind", "status"]);
                    }
                }
                expect(await send()).toMatchObject({ kind: "declared-error", errorCode: "EMAIL_DISABLED" });
                expect(await db.collection("ulvia_provider_keyed_receipts").countDocuments()).toBe(receipts);
                const identity = {
                    ...scope,
                    sourceId: "ulvia/cms.access",
                    installationId: installed.id,
                    direction: "return" as const,
                    credentialRef: installed.gatewayCredentialRef!,
                };
                const state = (await f.sourceCredentials.state(identity))!;
                await f.sourceCredentials.revoke(identity, state.revision);
                await expect(send()).rejects.toThrow("return authority");
                expect(await db.collection("ulvia_provider_keyed_receipts").countDocuments()).toBe(receipts);
            } finally {
                lease.release();
            }
            await f.reopen();
            const reopened = await f.nativeHost().sourceGateway(f.instance);
            try {
                expect(
                    await reopened.resource.invoker.invoke({
                        ...scope,
                        sourceId: "ulvia/cms.access",
                        capabilityId: "get-email-configuration",
                        input: {},
                        actor: { kind: "administrator", subjectId: administrator! },
                    }),
                ).toMatchObject({
                    kind: "success",
                    output: {
                        revision: migrated.revision + 1,
                        emailVerification: migrated.emailVerification,
                        passwordReset: migrated.passwordReset,
                    },
                });
            } finally {
                reopened.release();
            }
        } finally {
            try {
                await closeFixture?.();
            } finally {
                await mongo.close();
            }
        }
    },
    180_000,
);
