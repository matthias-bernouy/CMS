import { SourceAdministrationError } from "repository/repository/sources/runtime/core/administration/guard";
import { CollectionInstallationError } from "repository/collections/installations/core/resourceIsolation/errors";
import { CollectionValidationError } from "repository/collections/core/errors";
import { CollectionUpgradePlanError } from "repository/collections/installations/upgrades/runtime/CollectionUpgradePlanError";
import type { FeatureErrorMapper } from "@bernouy/ulvia-sdk";
import { InstallationError } from "repository/application/installations/core/errors";
import { DocumentationError } from "@bernouy/documentation";
import { RepositoryDiscoveryError } from "repository/repository/search/core/errors";
import { repositoryFailureDetails, repositoryFailureMessage } from "repository/repository-http/failure";
const collectionCommands = new Set([
    "uninstall-collection",
    "uninstall-contract",
    "get-collection-release",
    "list-site-usage",
    "install-collection",
    "install-collections",
    "update-collection-configuration",
    "configure-collection",
    "plan-collection-upgrade",
    "apply-collection-upgrade",
    "resume-collection-upgrade",
    "plan-contract-upgrade",
    "apply-contract-upgrade",
    "resume-contract-upgrade",
]);
const administrationCommands = new Set([
    "import-provider-manifest",
    "preview-provider-connection",
    "approve-provider-connection",
    "get-provider-access",
    "pair-provider-connection",
]);
const providerCommands = new Set([
    "set-provider-status",
    "gateway.provider.prepare",
    "gateway.dispatch.prepare",
    "gateway.invocation.issue",
]);
/** Preserve each workflow's classification without repeating catch wrappers in executors. */
export const mapInstallationError: FeatureErrorMapper = (cause, capability) => {
    if (cause instanceof CollectionUpgradePlanError && capability.id === "apply-collection-upgrade") {
        return { code: "INVALID_INPUT", output: { message: cause.message } };
    }
    const dependency = repositoryFailureDetails(cause);
    if (
        dependency &&
        Object.hasOwn(capability.errors, "CORE_UNAVAILABLE") &&
        (dependency.reason !== "http" ||
            (dependency.status ?? 0) >= 500 ||
            [408, 425, 429].includes(dependency.status ?? 0))
    ) {
        return {
            code: "CORE_UNAVAILABLE",
            output: { message: repositoryFailureMessage(dependency), repositoryFailure: dependency },
        };
    }
    if (cause instanceof CollectionInstallationError) {
        const code =
            cause.details.reason === "REVISION_CHANGED"
                ? "REVISION_CONFLICT"
                : cause.details.reason === "ALREADY_INSTALLED" && Object.hasOwn(capability.errors, "INVALID_STATE")
                  ? "INVALID_STATE"
                  : "INVALID_INPUT";
        if (!Object.hasOwn(capability.errors, code)) {
            return undefined;
        }
        const details = { message: "The collection installation was refused.", ...cause.details };
        const parsed = capability.errors[code]?.output?.safeParse(details);
        return { code, output: parsed?.success ? parsed.data : { message: details.message } };
    }
    let code: string | undefined;
    const record = cause && typeof cause === "object" ? cause : undefined;
    const status = record && "status" in record ? Number(record.status) : 0;
    const reason = record && "code" in record ? String(record.code) : "";
    if (
        capability.id.startsWith("uninstall-") &&
        reason === "uninstallation_blocked" &&
        record &&
        "issues" in record &&
        "issueCount" in record
    ) {
        return {
            code: "IN_USE",
            output: {
                message: "Uninstallation is blocked by resource usage or incomplete evidence.",
                issues: record.issues,
                issueCount: record.issueCount,
            },
        };
    }
    if (
        cause instanceof InstallationError ||
        cause instanceof SourceAdministrationError ||
        (capability.id.startsWith("documentation.") && cause instanceof DocumentationError) ||
        (capability.id.startsWith("repository.") && cause instanceof RepositoryDiscoveryError)
    ) {
        code = cause.code;
    } else if (capability.id.startsWith("initialization.")) {
        code =
            status === 409
                ? "REVISION_CONFLICT"
                : status === 423
                  ? "UPGRADE_IN_PROGRESS"
                  : status === 404
                    ? "NOT_FOUND"
                    : cause instanceof CollectionValidationError
                      ? "RELEASE_MISMATCH"
                      : cause instanceof TypeError || cause instanceof RangeError || status === 400 || status === 422
                        ? "INVALID_INPUT"
                        : "CORE_UNAVAILABLE";
    } else if (capability.id === "select-contract") {
        code =
            status === 403 || reason.endsWith("_protected") || reason === "cluster_logs_operator_only"
                ? "FORBIDDEN"
                : status === 409 || reason === "revision_conflict"
                  ? "REVISION_CONFLICT"
                  : cause instanceof TypeError
                    ? "INVALID_INPUT"
                    : reason
                      ? "INVALID_SELECTION"
                      : "CORE_UNAVAILABLE";
    } else if (providerCommands.has(capability.id)) {
        if (status === 403 || reason === "not_authorized") {
            code = "FORBIDDEN";
        } else if (status === 429) {
            code = "RATE_LIMITED";
        } else if (status === 404 || reason === "installation_not_found" || reason === "route_not_found") {
            code = "NOT_FOUND";
        } else if (status === 409 || reason === "revision_conflict") {
            code = "REVISION_CONFLICT";
        } else if (
            reason === "installation_revoked" ||
            reason === "installation_selected" ||
            reason.endsWith("_protected")
        ) {
            code = "INVALID_STATE";
        } else if (reason) {
            code = "INVALID_SELECTION";
        }
    } else if (capability.id.startsWith("gateway.delegation.") && reason === "not_authorized") {
        code = "FORBIDDEN";
    } else if (collectionCommands.has(capability.id) || administrationCommands.has(capability.id)) {
        if (status === 503) {
            code = "CORE_UNAVAILABLE";
        } else if (status === 404) {
            code = "NOT_FOUND";
        } else if (status === 409) {
            code = "REVISION_CONFLICT";
        } else if (status === 423) {
            code = "UPGRADE_IN_PROGRESS";
        } else if (cause instanceof TypeError || cause instanceof RangeError || status === 400 || status === 422) {
            code = "INVALID_INPUT";
        } else if (status === 403 && administrationCommands.has(capability.id)) {
            code = "FORBIDDEN";
        }
    }
    return code && Object.hasOwn(capability.errors, code)
        ? { code, output: { message: "The installation request was refused." } }
        : undefined;
};
