import { createSourceMachineCaller } from "../../../../packages/runtimes/ulvia-provider-server/src/runtime/gateway/native/sources/caller/machine";
import type { createNativeSourceGateway } from "../../../../packages/runtimes/ulvia-provider-server/src/runtime/gateway/native/sources";
import type { SourceCredentialStore } from "@bernouy/cms-gateway/source/credentials";
import { eventHash } from "@bernouy/cms-events";
import { MongoWorkflowStore } from "@bernouy/workflows/mongo";
import type { WorkflowTrigger } from "@bernouy/workflows";
import type { Db } from "mongodb";

/** A previously active, now suspended real consumer acknowledges its accepted in-flight delivery without starting a run. */
export async function suspendedEventReceiver(db: Db, id: string, administratorId: string) {
    const unused = async (): Promise<never> => {
        throw new Error("Suspended receiver must not read or write Workflow values");
    };
    const store = new MongoWorkflowStore(db, { accept: unused, purge: unused, put: unused, get: unused });
    await store.open();
    const pending: WorkflowTrigger = {
        id,
        revision: 1,
        workflowId: "inactive-native-fixture",
        workflowRevision: 1,
        administratorId,
        subscriptionId: id,
        subscriptionRevision: 1,
        state: "preparing",
    };
    await store.createTrigger(pending);
    if (
        !(await store.updateTrigger({ ...pending, revision: 2, state: "active" }, 1)) ||
        !(await store.updateTrigger({ ...pending, revision: 3, state: "suspended" }, 2))
    ) {
        throw new Error("Native receiver fixture could not suspend its accepted trigger");
    }
}

/** Test-only assembly of the mounted Source; production background callers bind the shipped code pin independently. */
export async function nativeEventMachine(
    gateway: Awaited<ReturnType<typeof createNativeSourceGateway>>,
    credentials: Pick<SourceCredentialStore, "state">,
    sourceId: string,
) {
    const selected = (await gateway.routes.resolve(gateway.scope, sourceId))!;
    const installed = selected.installation.installation;
    return createSourceMachineCaller({
        scope: gateway.scope,
        source: installed.approval.source,
        routes: gateway.routes,
        invoker: gateway.invoker,
        credentials,
        receiver: {
            authorityId: installed.authorityId,
            accountId: installed.accountId,
            runtimeInstanceId: installed.runtimeInstanceId,
            endpoint: installed.endpoint,
        },
    });
}

/** Exercise a real Access mutation and wait for its durable fact to be acknowledged by native Events. */
export async function nativeAccountFact(
    db: Db,
    gateway: Awaited<ReturnType<typeof createNativeSourceGateway>>,
    requests: readonly string[],
) {
    const previous = await db
        .collection("users")
        .find({}, { projection: { _id: 1 } })
        .limit(16)
        .toArray();
    const before = requests.filter((path) => path === "/events/publish").length;
    const result = await gateway.invoker.invoke({
        ...gateway.scope,
        sourceId: "ulvia/cms.access",
        capabilityId: "signup",
        input: {
            email: `source-events-${crypto.randomUUID()}@example.test`,
            password: "native-events-fixture-password",
        },
        actor: { kind: "anonymous" },
    });
    if (result.kind !== "success") {
        throw new Error("Native account fact fixture could not create its member");
    }
    const member = await db
        .collection("users")
        .findOne(
            { _id: { $nin: previous.map(({ _id }) => _id) } },
            { projection: { _id: 1, accessAccountCreatedEvent: 1 } },
        );
    if (!member?.accessAccountCreatedEvent) {
        throw new Error("Native signup did not atomically record its account fact");
    }
    const access = (await gateway.routes.resolve(gateway.scope, "ulvia/cms.access"))!;
    const receiptId = eventHash({
        owner: {
            siteId: gateway.scope.siteId,
            installationId: access.installation.installation.id,
            namespace: "ulvia/cms.access",
        },
        eventType: "account.created",
        producerEventId: member.accessAccountCreatedEvent.occurrenceId,
    });
    const expiry = Date.now() + 15000;
    while (Date.now() < expiry) {
        const current = await db
            .collection("users")
            .findOne({ _id: member._id }, { projection: { accessAccountCreatedEvent: 1 } });
        if (
            current &&
            !Object.hasOwn(current, "accessAccountCreatedEvent") &&
            (await db
                .collection<{ _id: string }>("event_publications")
                .findOne({ _id: receiptId }, { projection: { _id: 1 } })) &&
            requests.filter((path) => path === "/events/publish").length > before
        ) {
            return;
        }
        await Bun.sleep(50);
    }
    throw new Error("Native account fact was not acknowledged within its fixture deadline");
}
