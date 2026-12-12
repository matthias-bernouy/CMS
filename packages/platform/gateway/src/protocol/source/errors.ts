/** Receiver-owned refusal, separate from authored capability failures and their HTTP mappings. */
export class SourceInvocationRefused extends Error {
    constructor() {
        super("Native Source invocation authority is unavailable");
        this.name = "SourceInvocationRefused";
    }
}
