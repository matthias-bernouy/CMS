import type { SourceScope, SourceCapabilityGrants, StoredSourceSelections } from "@bernouy/ulvia-sources/runtime";
import {
    assertSourceScope,
    parseSourceSelections,
    parseSourceCapabilityGrants,
    planSourceSelections,
} from "@bernouy/ulvia-sources/runtime";
import { canonicalizeIJson } from "@bernouy/ulvia-sources/language/protocol";
import { sha256Digest } from "@bernouy/binary-media";
import type {
    SourceSelectionStore,
    SourceSelectionRecords,
    SourceSelectionDependencies,
} from "../../interfaces/selections";
import { parseStoredSourceSelections } from "@bernouy/ulvia-sources/runtime";
import { timestamp } from "../state";

/** Persists reviewed intent. Independent live authority fencing remains required at dispatch. */
export class SourceSelections implements SourceSelectionStore {
    readonly scope: SourceScope;
    constructor(
        scope: SourceScope,
        private readonly records: SourceSelectionRecords,
        private readonly dependencies: SourceSelectionDependencies,
        private readonly clock: () => string,
    ) {
        assertSourceScope(scope, scope);
        this.scope = Object.freeze({ instanceId: scope.instanceId, siteId: scope.siteId });
    }
    get(scope: SourceScope): Promise<StoredSourceSelections | null> {
        assertSourceScope(scope, this.scope);
        return this.records.get(this.scope);
    }
    current(scope: SourceScope) {
        assertSourceScope(scope, this.scope);
        return this.records.current(this.scope);
    }
    async replace(
        scope: SourceScope,
        value: unknown,
        revision: number,
        policy: SourceCapabilityGrants,
        beforeCommit?: () => Promise<void>,
    ) {
        assertSourceScope(scope, this.scope);
        const selections = parseSourceSelections(this.scope, value);
        const grants = parseSourceCapabilityGrants(policy);
        if (!Number.isSafeInteger(revision) || revision < 0 || revision >= Number.MAX_SAFE_INTEGER) {
            throw new Error("SOURCE_SELECTION_REVISION_CONFLICT");
        }
        const previous = await this.get(this.scope);
        if ((previous?.revision ?? 0) !== revision) {
            throw new Error("SOURCE_SELECTION_REVISION_CONFLICT");
        }
        const snapshot = await this.dependencies.capture(selections, grants);
        const plan = await planSourceSelections(this.scope, selections, snapshot.context);
        const now = timestamp(this.clock());
        if (previous && Date.parse(now) < Date.parse(previous.updatedAt)) {
            throw new Error("SOURCE_SELECTION_CLOCK_PREDATES_STORED_STATE");
        }
        const state = parseStoredSourceSelections(this.scope, {
            format: "ulvia-source-selections/v1",
            ...this.scope,
            revision: revision + 1,
            selections,
            grants,
            review: {
                planDigest: await sha256Digest(new TextEncoder().encode(canonicalizeIJson(plan))),
                installations: snapshot.installations,
            },
            updatedAt: now,
        });
        if (!(await this.dependencies.isCurrent(selections, state.review.installations))) {
            throw new Error("SOURCE_SELECTION_DEPENDENCIES_CHANGED");
        }
        await beforeCommit?.();
        if (!(await this.records.replace(state, revision))) {
            throw new Error("SOURCE_SELECTION_REVISION_CONFLICT");
        }
        return Object.freeze({ state, plan });
    }
}
