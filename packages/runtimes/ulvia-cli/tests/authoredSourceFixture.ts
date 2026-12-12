import { sourceHostname } from "@bernouy/ulvia-sources";
import { compileOfficialFeatures } from "@bernouy/ulvia-provider/build";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

/** Convert canonical monolithic protocol fixtures into the authored source tree. */
async function writeFragments(directory: string, source: string | Uint8Array | Record<string, unknown>): Promise<void> {
    const document =
        typeof source === "string" || source instanceof Uint8Array
            ? (JSON.parse(
                  new TextDecoder().decode(typeof source === "string" ? new TextEncoder().encode(source) : source),
              ) as Record<string, unknown>)
            : structuredClone(source);
    const capabilities = document.capabilities;
    if (!Array.isArray(capabilities) || capabilities.length === 0) {
        throw new TypeError("Contract fixture must contain capabilities");
    }
    delete document.capabilities;
    await mkdir(join(directory, "capabilities"), { recursive: true });
    await writeFile(join(directory, "definition.json"), JSON.stringify(document));
    for (const [index, value] of capabilities.entries()) {
        const capability = value as Record<string, unknown>;
        const { mocks, ...definition } = capability;
        await writeFile(join(directory, "capabilities", `${index}.json`), JSON.stringify(definition));
        if (!Array.isArray(mocks)) {
            continue;
        }
        await mkdir(join(directory, "mocks"), { recursive: true });
        for (const [mockIndex, mock] of mocks.entries()) {
            await writeFile(
                join(directory, "mocks", `${index}-${mockIndex}.json`),
                JSON.stringify({ capabilityId: capability.id, ...(mock as Record<string, unknown>) }),
            );
        }
    }
}

/** Translate immutable language test examples into native descriptive Sources. */
export async function writeAuthoredSourceFixture(
    directory: string,
    value: string | Uint8Array | Record<string, unknown>,
) {
    const document =
        typeof value === "string" || value instanceof Uint8Array
            ? JSON.parse(typeof value === "string" ? value : new TextDecoder().decode(value))
            : structuredClone(value);
    if (document.kind === "contract") {
        const { contractId, protocol: _protocol, kind: _kind, ...fields } = document;
        await writeFragments(directory, {
            ...fields,
            kind: "source",
            protocol: "ulvia-source/v1",
            sourceId: contractId,
            hostname: await sourceHostname(contractId),
            requires: [],
            publishedAt: "2026-12-12T00:00:00Z",
        });
        return;
    }
    await writeFragments(directory, document);
}

/** A descriptive test Source copies the SDK API, without a runtime/dependency claim. */
export async function writeSdkApiSourceFixture(directory: string, sourceId: string): Promise<string> {
    const admission = (await compileOfficialFeatures()).contracts.find(
        ({ release }) => release.contractId === sourceId,
    )!;
    const document = JSON.parse(admission.canonicalJson);
    delete document.documentation;
    await writeAuthoredSourceFixture(directory, document);
    for (const asset of admission.documentationAssets ?? []) {
        const target = join(directory, asset.id);
        await mkdir(dirname(target), { recursive: true });
        await writeFile(target, new Uint8Array(await asset.bytes.arrayBuffer()));
    }
    return directory;
}
