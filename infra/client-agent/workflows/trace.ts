import type { Trace } from "../fixture/score";
export function workflowTrace(trace: Trace, bytes: Uint8Array) {
    if (
        trace.status !== 200 ||
        !["/workspace.get", "/get-collection-details", "/get-collection-installation"].some((suffix) =>
            trace.path.endsWith(suffix),
        )
    ) {
        return;
    }
    const output = JSON.parse(new TextDecoder().decode(bytes));
    trace.listLimit = output.limit;
    trace.fileIds = output.items?.map((item: { fileId?: string }) => item.fileId);
    trace.collectionId = output.collectionId;
}
