import { expect } from "bun:test";
import { join } from "node:path";
import { publishDistribution } from "../../../../infra/distribution/publish";
import type { PublicationPorts } from "../../../../infra/distribution/publish";
import type { PublicationPhase } from "../../../../infra/distribution/options";
import { distributionFixture } from "../fixture";
import { upgradeProofFixture } from "./proofFixture";
import { UPGRADE_TARGET_VERSION } from "../../../../infra/releases/validation/policy";

export async function publicationFixture(version = UPGRADE_TARGET_VERSION) {
    const f = await distributionFixture(version);
    await upgradeProofFixture(f.destination, f.version);
    const calls: string[] = [];
    const remote = new Set<string>();
    let fail = "";
    const published = new Set<string>();
    const promoted = new Set<string>();
    const dependencies: PublicationPorts = {
        images: async () => {
            calls.push("inspect");
            return f.images;
        },
        remoteImages: async () => {
            calls.push("images-preflight");
            if (fail === "images-preflight") {
                throw new Error("remote image conflict");
            }
            return {
                publish: async () => {
                    for (const image of f.images) {
                        if (!remote.has(image.component)) {
                            calls.push(`push-${image.component}`);
                            if (fail === image.component) {
                                throw new Error("image publication failed");
                            }
                            remote.add(image.component);
                        }
                    }
                },
                verify: async () => {
                    calls.push("verify-images");
                    if (remote.size !== 2) {
                        throw new Error("runtime images missing");
                    }
                },
            };
        },
        repository: async (root) => {
            expect(root).toBe(join(f.destination, "repository"));
            calls.push("repository-preflight");
            if (fail === "repository-preflight") {
                throw new Error("Repository unavailable");
            }
            return {
                url: "https://repository.example",
                coordinates: [],
                publish: async () => {
                    calls.push("catalogue");
                    if (fail === "catalogue") {
                        throw new Error("Repository request failed (409)");
                    }
                },
            };
        },
        npm: async (archive, _version, _transport, packageName = "@cyaxis/ulvia") => {
            const kind = packageName === "@cyaxis/ulvia-sdk" ? "sdk" : "cli";
            const preflight = kind === "cli" ? "npm-preflight" : "sdk-preflight";
            const promotion = kind === "cli" ? "promotion" : "promotion-sdk";
            expect(archive).toBe(kind === "cli" ? f.archive : f.sdkArchive);
            calls.push(preflight);
            if (fail === preflight) {
                throw new Error("npm conflict");
            }
            return {
                publish: async () => {
                    calls.push(kind);
                    if (fail === kind) {
                        throw new Error("npm publication failed");
                    }
                    published.add(kind);
                },
                verify: async () => {
                    calls.push(`verify-${kind}`);
                    if (!published.has(kind)) {
                        throw new Error(`runtime ${kind} missing`);
                    }
                },
                promote: async () => {
                    calls.push(promotion);
                    if (fail === promotion) {
                        throw new Error("npm promotion failed");
                    }
                    promoted.add(kind);
                },
            };
        },
        run: async (args) => {
            calls.push(args.join(" "));
            return "";
        },
    };
    return {
        ...f,
        calls,
        remote,
        dependencies,
        promoted: () => promoted.size === 2,
        published,
        setFailure: (value: string) => {
            fail = value;
        },
        publish: (phase: PublicationPhase = "all") => publishDistribution(f.root, f.version, {}, dependencies, phase),
    };
}
