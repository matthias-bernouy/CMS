type Row = Record<string, unknown>;
const object = (value: unknown): Row =>
    value && typeof value === "object" && !Array.isArray(value) ? (value as Row) : {};
/** Captions are host-observed provenance, never task authorization or model-supplied labels. */
export class AgentImageProvenance {
    private readonly captures = new Map<string, Row>();
    private keep(map: Map<string, Row>, id: string, value: Row, maximum: number) {
        map.delete(id);
        map.set(id, value);
        if (map.size > maximum) {
            map.delete(map.keys().next().value!);
        }
    }
    record(contractId: string, capabilityId: string, input: Row, output: unknown) {
        const result = object(output);
        if (
            contractId === "ulvia/cms.content" &&
            capabilityId === "pages.capture" &&
            typeof result.captureId === "string"
        ) {
            const options = object(input.options);
            this.keep(
                this.captures,
                JSON.stringify([contractId, result.captureId]),
                {
                    kind: "cms-page",
                    pageId: input.id,
                    revision: input.expectedRevision,
                    viewport: { width: options.width, height: options.height },
                    mode: options.mode,
                },
                32,
            );
        }
    }
    label(contractId: string, capabilityId: string, input: Row) {
        const captureId = typeof input.captureId === "string" ? input.captureId : null;
        return JSON.stringify({
            contractId,
            capabilityId,
            captureId,
            evidence: captureId
                ? (this.captures.get(JSON.stringify([contractId, captureId])) ?? { kind: "unmapped-capture" })
                : { kind: "binary-capability" },
        });
    }
}
