import { createNodeLogSink } from "@bernouy/logging/node";
import { createObservabilityLogger } from "@bernouy/observability/logging";
import { currentRequestLogAttributes } from "@bernouy/http-runner/observability";

export function createEdgeDiagnostics(
    environment: Record<string, string | undefined>,
    scope?: { instanceId: string; origin: string },
) {
    const development = environment.MODE === "DEV";
    const fallback = createNodeLogSink({
        service: "cms-edge",
        level: development ? "debug" : "info",
        format: development ? "pretty" : "json",
        includeErrorStack: true,
    });
    return createObservabilityLogger({
        service: "cms-edge",
        level: development ? "debug" : "info",
        includeErrorStack: true,
        context: () => ({ ...scope, ...currentRequestLogAttributes() }),
        fallback,
    });
}
