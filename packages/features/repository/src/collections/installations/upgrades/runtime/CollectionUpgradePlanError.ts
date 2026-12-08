/** Safe refusal copy; incomplete evidence must never be reported as a concurrent write. */
export class CollectionUpgradePlanError extends Error {
    readonly status = 422;
    constructor(readonly state: "blocked" | "incomplete") {
        super(
            `The collection upgrade plan is ${state}. Run plan-collection-upgrade and inspect its issues before applying it.`,
        );
    }
}
