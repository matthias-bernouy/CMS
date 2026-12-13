import { createSourceHostHandler } from "@bernouy/ulvia-provider/sources";
import type { SourceHostResource } from "@bernouy/ulvia-provider/sources";
import { SOURCE_RUNTIME_REPORT_PATH } from "@bernouy/ulvia-sources/runtime";
import type { StoredSourceInstallation, SourceInstallationReference } from "@bernouy/ulvia-sources/runtime";
import type { NativeInstanceSourceHostOptions } from "./interfaces";
import { canonicalizeIJson } from "@bernouy/ulvia-sources/language/protocol";

/** Read the mounted, authenticated host's report; never copy predecessor readiness into native observations. */
export async function observeMountedSource(
    options: NativeInstanceSourceHostOptions,
    entry: { resource: SourceHostResource; row: StoredSourceInstallation },
    active: () => boolean,
) {
    let installed = entry.row.installation;
    const reference: SourceInstallationReference = {
        ...options.scope,
        sourceId: installed.approval.source.sourceId,
        installationId: installed.id,
    };
    const previous = await options.gateway.installations.get(reference);
    if (!previous || previous.installation.status === "revoked") {
        return;
    }
    const currentInstallation = previous.installation;
    if (
        canonicalizeIJson(currentInstallation.approval.source) !== canonicalizeIJson(entry.resource.source) ||
        currentInstallation.runtimeInstanceId !== entry.resource.scope.runtimeInstanceId ||
        currentInstallation.accountId !== entry.resource.scope.accountId ||
        currentInstallation.authorityId !== entry.resource.scope.authorityId ||
        currentInstallation.endpoint !== options.endpoint ||
        canonicalizeIJson(currentInstallation.configuration) !== canonicalizeIJson(installed.configuration)
    ) {
        throw new Error("Mounted Source code or configuration requires an explicit runtime replacement");
    }
    entry.row = previous;
    installed = currentInstallation;
    const key = await options.credentials.read({
        ...reference,
        direction: "forward",
        credentialRef: installed.credentialRef,
    });
    if (!key || !active()) {
        throw new Error("Mounted Source forward credential is unavailable");
    }
    const handler = createSourceHostHandler({
        authenticateInvocation: async () => null,
        authenticateReport: async (request) => {
            const proof = await options.gateway.authentication.authenticateReport(
                request.headers.get("authorization")?.slice(7) ?? "",
            );
            return proof &&
                proof.identity.instanceId === reference.instanceId &&
                proof.identity.siteId === reference.siteId &&
                proof.identity.sourceId === reference.sourceId &&
                proof.identity.installationId === reference.installationId &&
                active()
                ? { resource: entry.resource, release() {} }
                : null;
        },
    });
    const response = await handler(
        new Request(new URL(SOURCE_RUNTIME_REPORT_PATH, options.endpoint), {
            headers: { authorization: `Bearer ${key.secret}` },
        }),
    );
    if (response.status !== 200 || !active()) {
        await response.body?.cancel();
        throw new Error("Mounted Source report was refused");
    }
    const report: unknown = await response.json();
    const current = await options.gateway.installations.get(reference);
    if (!current || current.authorityDigest !== entry.row.authorityDigest || !active()) {
        throw new Error("Source installation changed during local observation");
    }
    entry.row = await options.gateway.installations.recordObservation(reference, current.revision, report);
}

/** One slow report must not delay every subsequent Source until its observation expires. */
export async function refreshMountedSources<T>(
    entries: IterableIterator<T>,
    active: () => boolean,
    observe: (entry: T) => Promise<void>,
) {
    const failures: unknown[] = [];
    const worker = async () => {
        while (active()) {
            const next = entries.next();
            if (next.done) {
                return;
            }
            try {
                await observe(next.value);
            } catch (error) {
                failures.push(error);
            }
        }
    };
    await Promise.all(Array.from({ length: 4 }, worker));
    if (failures.length) {
        throw new AggregateError(failures, "Mounted Source observations failed");
    }
}
