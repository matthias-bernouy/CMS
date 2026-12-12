import { confirmNpm } from "./confirmation";
import { compareSemVer } from "@bernouy/ulvia-sources/language/compatibility";
import { isReleaseVersion } from "../options";
import { CLI_PACKAGE, NPM_REGISTRY, npmMetadata, NpmMetadataUnavailableError } from "./registry";
import type { NpmPackage, NpmTransport } from "./registry";

export async function promoteNpm(
    version: string,
    transport: NpmTransport,
    packageName: NpmPackage = CLI_PACKAGE,
): Promise<void> {
    const tag = version.includes("-") ? "next" : "latest";
    async function current(signal?: AbortSignal): Promise<string | undefined> {
        const values = await npmMetadata(`-/package/${packageName.replace("/", "%2F")}/dist-tags`, transport, signal);
        if (values === undefined) {
            throw new NpmMetadataUnavailableError("npm dist-tags metadata is not yet visible");
        }
        if (!values || typeof values !== "object" || Array.isArray(values) || Object.keys(values).length > 8192) {
            throw new Error("Invalid npm dist-tags response");
        }
        const value = (values as Record<string, unknown>)[tag];
        if (value !== undefined && !isReleaseVersion(value)) {
            throw new Error(`Invalid npm ${tag} version`);
        }
        if (typeof value === "string" && compareSemVer(value, version) > 0) {
            throw new Error(`Refusing to move npm ${tag} backwards from ${value} to ${version}`);
        }
        return value as string | undefined;
    }
    if ((await current()) === version) {
        return;
    }
    let uncertain: unknown;
    try {
        await transport.run([
            "npm",
            "dist-tag",
            "add",
            `${packageName}@${version}`,
            tag,
            "--registry",
            NPM_REGISTRY,
            `--@cyaxis:registry=${NPM_REGISTRY}`,
        ]);
    } catch (error) {
        uncertain = error;
    }
    await confirmNpm(
        async (signal) => (await current(signal)) === version,
        `npm ${tag} promotion`,
        transport.confirmation,
        uncertain,
    );
}
