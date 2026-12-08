import { capabilitiesFor, contractString, z } from "@bernouy/ulvia-sdk";
import type { CapabilitySource, ProviderCapabilityContext } from "@bernouy/ulvia-sdk";
import type { MonitoringServices } from "../interfaces/Monitoring";
import { MonitoringError } from "../core/batches";

export const CONTRACT_ID = "ulvia/cms.monitoring";
export const defineCapability = capabilitiesFor<MonitoringServices>();
const message = z.strictObject({ message: contractString({ maxLength: 256 }) });
export const errors = {
    INVALID_INPUT: { retryable: false, output: message },
    INVALID_CURSOR: { retryable: false, output: message },
    FORBIDDEN: { retryable: false, output: message },
    NOT_FOUND: { retryable: false, output: message },
    QUERY_TOO_LARGE: { retryable: false, output: message },
    BATCH_CONFLICT: { retryable: false, output: message },
    CAPACITY_EXCEEDED: { retryable: true, output: message },
    CORE_UNAVAILABLE: { retryable: true, output: message },
};
export function bindings(id: string, command = false) {
    return [
        {
            id: "http",
            transport: "http",
            method: id === "processes.query" ? "GET" : command ? "POST" : "QUERY",
            path: `/monitoring/${id}`,
            input: id === "processes.query" ? {} : { body: true as const },
            response: {
                successStatuses: [200],
                contentTypes: ["application/json"],
                errorStatuses: {
                    INVALID_INPUT: 422,
                    INVALID_CURSOR: 422,
                    FORBIDDEN: 403,
                    NOT_FOUND: 404,
                    QUERY_TOO_LARGE: 422,
                    BATCH_CONFLICT: 409,
                    CAPACITY_EXCEEDED: 429,
                    CORE_UNAVAILABLE: 503,
                },
            },
        },
    ] as const;
}
type Context = ProviderCapabilityContext<CapabilitySource>;
async function assertControl(context: Context, services: MonitoringServices) {
    if (
        !context.invocation ||
        context.invocation.contractId !== CONTRACT_ID ||
        !context.subjectId ||
        context.systemServiceId ||
        context.sourceInstallationId ||
        context.controlAuthority ||
        context.delegation
    ) {
        throw new MonitoringError("FORBIDDEN");
    }
    try {
        await services.monitoring.authority.assertAdministrator({
            instanceId: context.invocation.instanceId,
            subjectId: context.subjectId,
        });
    } catch {
        throw new MonitoringError("FORBIDDEN");
    }
}
export const authorize: NonNullable<Parameters<typeof defineCapability>[0]["authorize"]> = ({ context, services }) =>
    assertControl(context, services);
export async function controlRead<T>(
    context: Context,
    services: MonitoringServices,
    read: () => T | Promise<T>,
): Promise<T> {
    await assertControl(context, services);
    const result = await read();
    await assertControl(context, services);
    return result;
}
