import { sha256Digest, snapshotBinary } from "@bernouy/binary-media";
import type { ContractBundleAsset, ContractFixtureAssetDefinition } from "@bernouy/ulvia-sources/language";
import { DEFAULT_RELEASE_LIMITS } from "@bernouy/ulvia-sources/language";
import type { FeatureFixtureSource } from "ulvia-sdk/interfaces/features";
import { SDK_BUILD_LIMITS } from "ulvia-sdk/compiler/limits";
import { SdkDefinitionError } from "ulvia-sdk/schema/errors";

export function snapshotFixtures(
    fixtures: readonly FeatureFixtureSource[] = [],
    limits: Pick<typeof SDK_BUILD_LIMITS, "fixtureBytes" | "totalFixtureBytes"> = SDK_BUILD_LIMITS,
) {
    if (fixtures.length > DEFAULT_RELEASE_LIMITS.maxFixtureAssets) {
        throw new SdkDefinitionError("Too many mock fixtures", "$.fixtures");
    }
    let total = 0;
    return fixtures.map(({ id, mediaType, bytes }) => {
        const size = bytes instanceof Blob ? bytes.size : bytes.byteLength;
        total += size;
        if (size > limits.fixtureBytes || total > limits.totalFixtureBytes) {
            throw new SdkDefinitionError("Mock fixture exceeds the build byte budget", "$.fixtures");
        }
        const snapshot = snapshotBinary(bytes);
        return { id, mediaType, bytes: snapshot };
    });
}

export async function compileFixtures(fixtures: ReturnType<typeof snapshotFixtures>): Promise<{
    readonly metadata: readonly ContractFixtureAssetDefinition[];
    readonly assets: readonly ContractBundleAsset[];
}> {
    const metadata: ContractFixtureAssetDefinition[] = [];
    const assets: ContractBundleAsset[] = [];
    for (const fixture of fixtures) {
        metadata.push({
            id: fixture.id,
            mediaType: fixture.mediaType,
            byteLength: fixture.bytes.size,
            digest: await sha256Digest(new Uint8Array(await fixture.bytes.arrayBuffer())),
        });
        assets.push({ id: fixture.id, bytes: fixture.bytes });
    }
    return { metadata, assets };
}
