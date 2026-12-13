type Closeable = Readonly<{ close(): Promise<void> }>;
type Stoppable = Readonly<{ stop(): Promise<void> }>;

type InstanceResources = Readonly<{
    documentationTimer?: ReturnType<typeof setInterval>;
    execution?: Stoppable;
    recovery?: Stoppable;
    automationRecovery?: Stoppable;
    events?: Stoppable;
    accounts?: Stoppable;
    workflows?: Stoppable;
    formsRecovery?: Stoppable;
    forms?: Stoppable;
    operations?: Stoppable;
    sources?: Closeable;
    registry?: Closeable;
    documentation?: Closeable;
    diagnostics: Closeable;
    stores: Closeable;
}>;

/** Stop work before its dependencies; one failed disposer must not leak the other services. */
export async function closeInstanceComposition(resources: InstanceResources): Promise<void> {
    clearInterval(resources.documentationTimer);
    const errors: unknown[] = [];
    for (const dispose of [
        () => resources.execution?.stop(),
        () => resources.automationRecovery?.stop(),
        () => resources.accounts?.stop(),
        () => resources.workflows?.stop(),
        () => resources.events?.stop(),
        () => resources.formsRecovery?.stop(),
        () => resources.forms?.stop(),
        () => resources.recovery?.stop(),
        () => resources.operations?.stop(),
        () => resources.sources?.close(),
        () => resources.registry?.close(),
        () => resources.documentation?.close(),
        () => resources.diagnostics.close(),
        () => resources.stores.close(),
    ]) {
        try {
            await dispose();
        } catch (error) {
            errors.push(error);
        }
    }
    if (errors.length > 0) {
        throw new AggregateError(errors, "Provider instance resource disposal failed");
    }
}
