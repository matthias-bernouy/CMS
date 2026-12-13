import { parseHttpUrl, parsePort, requiredEnv, type RuntimeEnvSource } from "./runtimeEnvParsing";
import { parseRuntimeKekConfig, type RuntimeKekConfig } from "./runtimeEnvKek";
import { assertProviderConnectionToken } from "@bernouy/ulvia-sources/execution/installations";
import { isAbsolute } from "node:path";

export type ProviderRuntimeEnv = Readonly<{
    ULVIA_PROVIDER_PORT: number;
    ULVIA_PROVIDER_HOST: string;
    ULVIA_PROVIDER_PUBLIC_URL: string;
    ULVIA_PROVIDER_OPERATOR_TOKEN: string;
    ULVIA_AGENT_DIAGNOSTICS_TOKEN?: string;
    MONGO_URL: string;
    CMS_FILES_DIR: string;
    CMS_SESSION_SECRET: string;
    CMS_KEK: RuntimeKekConfig;
    ULVIA_EMBEDDING_MODEL_DIR?: string;
    ULVIA_BOOTSTRAP_DIR?: string;
    ULVIA_CAPTURE_SOCKET?: string;
    ULVIA_REPOSITORY_ARCHIVE_RETENTION_DAYS?: number;
    ULVIA_EXECUTION_PROFILE_FILE?: string;
    ULVIA_MAINTENANCE_FILE?: string;
}>;

export function readProviderRuntimeEnv(source: RuntimeEnvSource): ProviderRuntimeEnv {
    const ULVIA_PROVIDER_PORT = parsePort(source.ULVIA_PROVIDER_PORT, "ULVIA_PROVIDER_PORT", 5103);
    const ULVIA_PROVIDER_PUBLIC_URL = parseHttpUrl(
        requiredEnv(source, "ULVIA_PROVIDER_PUBLIC_URL"),
        "ULVIA_PROVIDER_PUBLIC_URL",
    );
    assertProviderOrigin(ULVIA_PROVIDER_PUBLIC_URL, ULVIA_PROVIDER_PORT);
    const modelDirectory = source.ULVIA_EMBEDDING_MODEL_DIR?.trim();
    if (modelDirectory && !isAbsolute(modelDirectory)) {
        throw new Error("ULVIA_EMBEDDING_MODEL_DIR must be an absolute path");
    }
    const bootstrapDirectory = source.ULVIA_BOOTSTRAP_DIR?.trim();
    if (bootstrapDirectory && !isAbsolute(bootstrapDirectory)) {
        throw new Error("ULVIA_BOOTSTRAP_DIR must be an absolute path");
    }
    const maintenanceFile = source.ULVIA_MAINTENANCE_FILE?.trim();
    if (maintenanceFile && !isAbsolute(maintenanceFile)) {
        throw new Error("ULVIA_MAINTENANCE_FILE must be absolute");
    }
    const executionProfile = source.ULVIA_EXECUTION_PROFILE_FILE?.trim();
    if (executionProfile && !isAbsolute(executionProfile)) {
        throw new Error("ULVIA_EXECUTION_PROFILE_FILE must be absolute");
    }
    const captureSocket = source.ULVIA_CAPTURE_SOCKET?.trim();
    if (captureSocket && (!isAbsolute(captureSocket) || Buffer.byteLength(captureSocket) > 100)) {
        throw new Error("ULVIA_CAPTURE_SOCKET must be an absolute Unix path of at most 100 bytes");
    }
    const diagnostics = source.ULVIA_AGENT_DIAGNOSTICS_TOKEN;
    const token = source.ULVIA_PROVIDER_OPERATOR_TOKEN;
    requiredEnv(source, "ULVIA_PROVIDER_OPERATOR_TOKEN");
    try {
        if (token !== token?.trim()) {
            throw new TypeError("token whitespace");
        }
        assertProviderConnectionToken(token!);
    } catch {
        throw new Error("ULVIA_PROVIDER_OPERATOR_TOKEN is invalid");
    }
    const retention = source.ULVIA_REPOSITORY_ARCHIVE_RETENTION_DAYS;
    if (
        retention !== undefined &&
        (!/^[0-9]+$/u.test(retention) || Number(retention) < 1 || Number(retention) > 3650)
    ) {
        throw new Error("ULVIA_REPOSITORY_ARCHIVE_RETENTION_DAYS must be between 1 and 3650");
    }
    if (diagnostics !== undefined) {
        if (diagnostics !== diagnostics.trim() || diagnostics === token) {
            throw new Error("ULVIA_AGENT_DIAGNOSTICS_TOKEN requires a distinct credential");
        }
        assertProviderConnectionToken(diagnostics);
    }
    return {
        ...(retention === undefined ? {} : { ULVIA_REPOSITORY_ARCHIVE_RETENTION_DAYS: Number(retention) }),

        ...(diagnostics !== undefined ? { ULVIA_AGENT_DIAGNOSTICS_TOKEN: diagnostics } : {}),
        ULVIA_PROVIDER_PORT,
        ULVIA_PROVIDER_HOST: parseListenerHost(source.ULVIA_PROVIDER_HOST),
        ULVIA_PROVIDER_PUBLIC_URL,
        ULVIA_PROVIDER_OPERATOR_TOKEN: token!,
        MONGO_URL: requiredEnv(source, "MONGO_URL"),
        CMS_FILES_DIR: requiredEnv(source, "CMS_FILES_DIR"),
        CMS_SESSION_SECRET: requiredEnv(source, "CMS_SESSION_SECRET"),
        CMS_KEK: parseRuntimeKekConfig(source),
        ...(modelDirectory ? { ULVIA_EMBEDDING_MODEL_DIR: modelDirectory } : {}),
        ...(bootstrapDirectory ? { ULVIA_BOOTSTRAP_DIR: bootstrapDirectory } : {}),
        ...(executionProfile ? { ULVIA_EXECUTION_PROFILE_FILE: executionProfile } : {}),
        ...(captureSocket ? { ULVIA_CAPTURE_SOCKET: captureSocket } : {}),
        ...(maintenanceFile ? { ULVIA_MAINTENANCE_FILE: maintenanceFile } : {}),
    };
}

function assertProviderOrigin(origin: string, port: number): void {
    const endpoint = new URL(origin);
    const actualPort = Number(endpoint.port || (endpoint.protocol === "https:" ? "443" : "80"));
    if (actualPort !== port || endpoint.pathname !== "/") {
        throw new Error("ULVIA_PROVIDER_PUBLIC_URL must identify the configured ULVIA_PROVIDER_PORT root");
    }
}

function parseListenerHost(raw: string | undefined): string {
    const value = raw?.trim() || "0.0.0.0";
    if (value.length > 253 || /[\s/\\?#@\[\]]/u.test(value)) {
        throw new Error("ULVIA_PROVIDER_HOST must be a hostname or IP address without a port");
    }
    try {
        new URL(`http://${value.includes(":") ? `[${value}]` : value}/`);
    } catch {
        throw new Error("ULVIA_PROVIDER_HOST must be a hostname or IP address without a port");
    }
    return value;
}
