import type {
    SourceDelegationAuthorityPort,
    SourceDelegationAuthorityOptions,
    SourceDelegationIssue,
    SourceDelegationCall,
    SourceDelegationProof,
    SourceDelegationReceiverIntent,
} from "../../interfaces/authority";
import type { SourceScope } from "@bernouy/ulvia-sources/runtime";
import { assertSourceScope } from "@bernouy/ulvia-sources/runtime";
import { canonicalizeIJson, parseStrictJson } from "@bernouy/ulvia-sources/language/protocol";
import { isResourceId } from "@bernouy/resource-identity";
import { parseSourceInvocationActor } from "cms-gateway/protocol/source/claims";
import { fields, requestId, text } from "cms-gateway/protocol/source/fields";
import { sourceDelegationOptions } from "../options";
import {
    delegationDenied,
    grantedDelegationCapability,
    matchesDelegationRoot,
    sourceDelegationAllows,
} from "../validation";
import {
    delegationTime,
    parseSourceDelegationRecord,
    sourceDelegationHash,
    SOURCE_DELEGATION_LIMITS,
} from "../records";
import { sourceDelegationFence } from "./fence";
import { issueSourceDelegation } from "./issue";
import { assertReceiverDelegationAuthority } from "./receiver";

/** Native browser delegation: exact Source origins and current CMS actor/credential authority stay separate. */
export class SourceDelegationAuthority implements SourceDelegationAuthorityPort {
    private readonly options: SourceDelegationAuthorityOptions;
    constructor(value: SourceDelegationAuthorityOptions) {
        this.options = sourceDelegationOptions(value);
    }
    issue(value: SourceDelegationIssue) {
        return issueSourceDelegation(this.options, value);
    }
    /** Trusted receiver context only; public delegation still requires authorize(ticket). */
    assertReceiverAuthority(value: SourceDelegationReceiverIntent): Promise<void> {
        return assertReceiverDelegationAuthority(this.options, value);
    }
    async authorize(value: SourceDelegationCall): Promise<SourceDelegationProof> {
        const row = fields(parseStrictJson(canonicalizeIJson(value, 12), 8192, 12), [
            "instanceId",
            "siteId",
            "ticket",
            "origin",
            "sourceId",
            "capabilityId",
        ]);
        assertSourceScope(row as unknown as SourceScope, this.options.scope);
        const hash = sourceDelegationHash(row.ticket as string);
        const actor = parseSourceInvocationActor({
            ...fields(row.origin, ["source", "installationId", "credentialFingerprint"]),
            kind: "source",
        });
        if (actor.kind !== "source") {
            return delegationDenied();
        }
        const { kind: _, ...origin } = actor;
        if (!isResourceId(row.sourceId)) {
            return delegationDenied();
        }
        const sourceId = row.sourceId as string;
        const capabilityId = text(row.capabilityId, /^(?=.{1,128}$)[a-z][a-z0-9]*(?:[.-][a-z][a-z0-9]*)*$/u);
        const reference = { ...this.options.scope, hash };
        const found = await this.options.store.get(reference, this.now());
        if (!found) {
            return delegationDenied();
        }
        const record = parseSourceDelegationRecord(this.options.scope, found);
        if (
            record.hash !== hash ||
            canonicalizeIJson(record.target.source) !== canonicalizeIJson(origin.source) ||
            record.target.installationId !== origin.installationId ||
            record.credentialFingerprint !== origin.credentialFingerprint
        ) {
            return delegationDenied();
        }
        const [root, target] = await Promise.all([
            this.options.routes.resolve(this.options.scope, record.target.requested.sourceId),
            this.options.routes.resolve(this.options.scope, sourceId),
        ]);
        if (!root || !target || !matchesDelegationRoot(record, root)) {
            return delegationDenied();
        }
        const from = grantedDelegationCapability(root, record.capabilityId, record.actor).definition;
        const to = grantedDelegationCapability(target, capabilityId, record.actor).definition;
        if (!sourceDelegationAllows(root, from, target, to)) {
            return delegationDenied();
        }
        const assertCurrent = sourceDelegationFence(this.options, record, root, target, capabilityId);
        await assertCurrent();
        let attempted = false;
        return Object.freeze({
            actor: record.actor,
            origin: Object.freeze(origin),
            rootRequestId: record.requestId,
            root: Object.freeze({ requested: record.target.requested, capabilityId: record.capabilityId }),
            expiresAt: record.expiresAt,
            target,
            assertCurrent,
            consume: async (bytes: number) => {
                if (
                    attempted ||
                    !Number.isSafeInteger(bytes) ||
                    bytes < 0 ||
                    bytes > SOURCE_DELEGATION_LIMITS.requestBytes
                ) {
                    return delegationDenied();
                }
                attempted = true;
                await assertCurrent();
                if (!(await this.options.store.consume(reference, this.now(), bytes))) {
                    return delegationDenied();
                }
                await assertCurrent();
            },
        });
    }
    async close(value: SourceScope & { ticket: string; requestId: string }): Promise<void> {
        const row = fields(parseStrictJson(canonicalizeIJson(value), 1024, 4), [
            "instanceId",
            "siteId",
            "ticket",
            "requestId",
        ]);
        assertSourceScope(row as unknown as SourceScope, this.options.scope);
        const hash = sourceDelegationHash(row.ticket as string);
        await this.options.store.close({ ...this.options.scope, hash }, requestId(row.requestId));
    }
    private now() {
        return delegationTime((this.options.now ?? Date.now)());
    }
}
