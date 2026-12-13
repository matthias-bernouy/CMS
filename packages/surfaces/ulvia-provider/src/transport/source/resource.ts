import { sourceMetadata } from "@bernouy/ulvia-sources";
import { assertSourceScope, parseSourceRuntimeReport } from "@bernouy/ulvia-sources/runtime";
import { parseVersionRange, satisfiesVersionRange } from "@bernouy/ulvia-sources/language/compatibility";
import { canonicalizeIJson, parseStrictJson, isResourceId } from "@bernouy/ulvia-sources/language/protocol";
import type { SourceReceiverScope } from "@bernouy/cms-gateway/source/protocol";
import type { SourceHostResourceOptions, SourceHostResource } from "./interfaces";

const resources = new WeakMap<SourceHostResource, ReturnType<typeof capture>>();

/** Prepare one exact native SDK runtime; no persistence, environment or listener is chosen here. */
export function createSourceHostResource(options: SourceHostResourceOptions): SourceHostResource {
    const captured = capture(options);
    const resource = Object.freeze({
        source: captured.pin,
        scope: captured.scope,
        fetch: captured.fetch,
    }) as SourceHostResource;
    resources.set(resource, captured);
    return resource;
}
export function sourceHostResource(resource: SourceHostResource) {
    const value = resources.get(resource);
    if (!value) {
        throw new TypeError("Source host requires an exact prepared native runtime");
    }
    return value;
}

function capture(options: SourceHostResourceOptions) {
    const source = sourceMetadata(options.runtime.source);
    const scope = sourceHostScope(options.scope);
    const connection = source.release.connection;
    if (!connection || typeof options.runtime.fetch !== "function" || typeof options.readReport !== "function") {
        throw new TypeError("Source host requires executable code-owned metadata and explicit host ports");
    }
    const pin = Object.freeze({
        sourceId: source.release.sourceId,
        version: source.release.version,
        digest: source.digest,
    });
    const fetch = options.runtime.fetch.bind(options.runtime);
    const readReport = options.readReport.bind(options);
    const buildVersionRange = parseVersionRange(connection.buildVersionRange, "$.connection.buildVersionRange");
    return Object.freeze({
        pin,
        scope,
        fetch,
        report: async () => {
            const report = parseSourceRuntimeReport(await readReport());
            if (
                report.source.sourceId !== pin.sourceId ||
                report.source.version !== pin.version ||
                report.source.digest !== pin.digest ||
                report.instanceId !== scope.runtimeInstanceId ||
                report.account.id !== scope.accountId ||
                !satisfiesVersionRange(report.build.version, buildVersionRange)
            ) {
                throw new TypeError(
                    "Source runtime report disagrees with its code-owned Source, account, audience or build policy",
                );
            }
            return report;
        },
    });
}
function sourceHostScope(value: SourceReceiverScope): SourceReceiverScope {
    const row = parseStrictJson(canonicalizeIJson(value, 4), 4096, 4) as SourceReceiverScope;
    const keys = ["instanceId", "siteId", "runtimeInstanceId", "accountId", "authorityId"];
    if (
        !row ||
        typeof row !== "object" ||
        Object.keys(row).length !== keys.length ||
        keys.some((key) => !Object.hasOwn(row, key)) ||
        !isResourceId(row.authorityId) ||
        [row.runtimeInstanceId, row.accountId].some(
            (id) => typeof id !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u.test(id),
        )
    ) {
        throw new TypeError("Source host requires one explicit native receiver scope");
    }
    assertSourceScope(row, row);
    return Object.freeze(row);
}
