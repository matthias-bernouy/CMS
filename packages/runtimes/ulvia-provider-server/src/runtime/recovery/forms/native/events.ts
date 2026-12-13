import { FormsError, submissionValues } from "@bernouy/forms";
import type { FormsRepository, FormsServices, FormsSubmissionEvents } from "@bernouy/forms";
import { eventDefinitionDigest, eventHash } from "@bernouy/cms-events";
import { canonicalizeIJson } from "@bernouy/ulvia-sources/language/protocol";
import { SourceGatewayError, sourceTargetPin } from "@bernouy/cms-gateway/source";
import { parseSourceReference } from "@bernouy/ulvia-sources/runtime";
import { createScopedSourceCaller } from "../../../gateway/native/sources/caller";
import { createSourceMachineCaller } from "../../../gateway/native/sources/caller/machine";
import type { SourceMachineCallerOptions } from "../../../gateway/native/sources/caller/interfaces";
import type { createNativeSourceGateway } from "../../../gateway/native/sources";

/** Accepted answers retain only an opaque initiator proof; capture and background publication use separate Gateway authorities. */
export function nativeFormsEvents(
    gateway: Awaited<ReturnType<typeof createNativeSourceGateway>>,
    machine: SourceMachineCallerOptions,
    forms: FormsRepository,
) {
    const sourceId = "ulvia/cms.forms";
    const eventType = "submission.created";
    const source = parseSourceReference(machine.source);
    const receiver = Object.freeze({ ...machine.receiver });
    const caller = createScopedSourceCaller({ ...machine, sourceId });
    const background = createSourceMachineCaller(machine);
    const own = async () => {
        const route = await gateway.routes.resolve(gateway.scope, sourceId);
        const installed = route?.installation.installation;
        if (
            !route ||
            !installed ||
            canonicalizeIJson(installed.approval.source) !== canonicalizeIJson(source) ||
            installed.authorityId !== receiver.authorityId ||
            installed.accountId !== receiver.accountId ||
            installed.endpoint !== receiver.endpoint ||
            installed.runtimeInstanceId !== receiver.runtimeInstanceId
        ) {
            throw new FormsError("CORE_UNAVAILABLE");
        }
        const metadata = await gateway.routes.describe(gateway.scope, sourceId);
        const declared = metadata?.events.find(
            ({ definition, owner }) => definition.id === eventType && owner.sourceId === sourceId,
        );
        if (
            !metadata ||
            !declared ||
            canonicalizeIJson(metadata.selectionState) !== canonicalizeIJson(route.selectionState) ||
            !(await gateway.routes.isCurrent(route))
        ) {
            throw new FormsError("CORE_UNAVAILABLE");
        }
        const owner = { siteId: gateway.scope.siteId, installationId: installed.id, namespace: sourceId };
        return {
            owner,
            definitionId: eventHash({ owner, eventType, eventDigest: eventDefinitionDigest(declared.definition) }),
        };
    };
    const publication: FormsSubmissionEvents = {
        async prepare(causation, proof) {
            const selected = await own();
            return {
                initiatorProof: proof ?? null,
                installationId: selected.owner.installationId,
                definitionId: selected.definitionId,
                causation: [...causation],
                state: "pending",
                attempts: 0,
                token: null,
                dueAt: new Date().toISOString(),
            };
        },
        async publish(record) {
            const selected = await own();
            if (
                !record.event ||
                record.event.installationId !== selected.owner.installationId ||
                record.event.definitionId !== selected.definitionId
            ) {
                throw new FormsError("CORE_UNAVAILABLE");
            }
            const version = await forms.version(record.formId, record.formVersion);
            const target = await gateway.routes.resolve(gateway.scope, "ulvia/cms.events");
            if (!target) {
                throw new FormsError("CORE_UNAVAILABLE");
            }
            const result = await background.invoke(
                "ulvia/cms.events",
                "events.publish",
                {
                    contractId: sourceId,
                    eventType,
                    occurrenceId: record.receiptId,
                    payloadJson: canonicalizeIJson({
                        formId: record.formId,
                        formVersion: record.formVersion,
                        submissionId: record.receiptId,
                        receivedAt: record.receivedAt,
                        answers: submissionValues(version.draft.fields, record.answers),
                    }),
                    ...(record.event.initiatorProof ? { initiatorProof: record.event.initiatorProof } : {}),
                },
                { authority: "source", expectedTarget: sourceTargetPin(target) },
                record.event.causation,
            );
            if (result.kind !== "success") {
                throw new FormsError("CORE_UNAVAILABLE");
            }
        },
    };
    const captureInitiator: NonNullable<FormsServices["captureInitiator"]> = async (context, occurrenceId) => {
        const claims = context.sourceInvocation;
        if (!claims) {
            throw new FormsError("SUBMISSION_NOT_ALLOWED");
        }
        const browser = ["anonymous", "user", "administrator"].includes(claims.actor.kind);
        if (browser && (!claims.delegation || claims.delegation.expiresAt <= Date.now())) {
            throw new FormsError("SUBMISSION_NOT_ALLOWED");
        }
        const selected = await own();
        let result;
        try {
            result = await caller.invoke(
                context,
                "ulvia/cms.events",
                "initiators.capture",
                { contractId: sourceId, eventType, occurrenceId },
                { authority: browser ? "delegated" : "source" },
            );
        } catch (error) {
            if (error instanceof SourceGatewayError && error.code === "not_authorized") {
                throw new FormsError("SUBMISSION_NOT_ALLOWED");
            }
            throw error;
        }
        if (result.kind !== "success" || (await own()).definitionId !== selected.definitionId) {
            throw new FormsError("CORE_UNAVAILABLE");
        }
        return (result.output as { proof: string }).proof;
    };
    return { publication, captureInitiator };
}
