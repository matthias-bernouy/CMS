/** One command may retain at most 512 MiB of immutable publication payloads. */
export class PushByteBudget {
    private bytes = 0;

    reserve(canonicalJson: string, assets: readonly { byteLength: number }[], sourceJson?: string) {
        this.bytes += Buffer.byteLength(canonicalJson) + Buffer.byteLength(sourceJson ?? "");
        for (const asset of assets) {
            this.bytes += asset.byteLength;
        }
        if (this.bytes > 512 * 1024 * 1024) {
            throw new TypeError("Push preflight exceeds its 512 MiB aggregate byte bound");
        }
    }
}
