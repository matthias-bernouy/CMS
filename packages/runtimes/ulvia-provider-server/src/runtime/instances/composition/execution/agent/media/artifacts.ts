import { createHash } from "node:crypto";
import { posix } from "node:path";
import { z } from "@bernouy/ulvia-sdk";
import { WorkspaceBridgeRefusal } from "@bernouy/sandbox/worker";
import { binaryOperation } from "./transferSchema";
import { AgentBinaryTransfers } from "./transfers";
import type { CaptureEvidence } from "../../stores/diagnostics/composition";
const metadata = z.strictObject({
    path: z
        .string()
        .min(12)
        .max(4096)
        .refine((value) => posix.normalize(value).startsWith("/workspace/")),
    label: z.string().min(1).max(1024),
    contentType: z.string().min(1).max(255),
});
type Attachment = { attach(stream: ReadableStream<Uint8Array>, contentType: string, label: string): Promise<unknown> };
/** Workspace content and captions are untrusted evidence, never verified browser observations. */
export function workspaceArtifacts(options: {
    transfers: AgentBinaryTransfers;
    images: Attachment;
    capture?: CaptureEvidence;
    event(type: string, text: string): Promise<void>;
}) {
    return async (args: unknown[]) => {
        const descriptor = metadata.safeParse(args[0]);
        const operation = binaryOperation.safeParse(args[1]);
        if (!descriptor.success || !operation.success || operation.data.action === "download") {
            throw new WorkspaceBridgeRefusal("Invalid workspace artifact descriptor.");
        }
        const value = descriptor.data;
        if (operation.data.action === "begin" && operation.data.contentType !== value.contentType) {
            throw new WorkspaceBridgeRefusal("Artifact content type differs from its transfer.");
        }
        const binding = createHash("sha256")
            .update(JSON.stringify(["workspace-artifact", value]))
            .digest("hex");
        const transfer = options.transfers.prepare(binding, operation.data);
        if (transfer.handled) {
            return transfer.value;
        }
        const bytes = Buffer.from(await new Response(transfer.body.stream).arrayBuffer());
        const label = JSON.stringify({ kind: "workspace-file", ...value, sourceVerified: false });
        let attachment: unknown;
        if (value.contentType === "image/png") {
            if (
                bytes.length < 24 ||
                bytes.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a" ||
                bytes.readUInt32BE(16) < 1 ||
                bytes.readUInt32BE(20) < 1 ||
                bytes.readUInt32BE(16) * bytes.readUInt32BE(20) > 16_777_216
            ) {
                throw new WorkspaceBridgeRefusal("Artifact is not a bounded PNG image.");
            }
            attachment = await options.images.attach(
                new Blob([new Uint8Array(bytes)]).stream(),
                value.contentType,
                label,
            );
        }
        await transfer.recordEvidence();
        const receipt = {
            ...value,
            digest: transfer.digest,
            sizeBytes: bytes.length,
            sourceVerified: false,
            ...(attachment ? { attachment } : {}),
        };
        await options.capture?.("workspace.artifact", receipt);
        await options.event("workspace.artifact", JSON.stringify(receipt));
        return receipt;
    };
}
