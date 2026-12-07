import { expect, test } from "bun:test";
import { instanceContainers } from "../containers";
import { connectClient } from "../../client-sdk/connection";
import { publicationRefusal } from "./client";
import { sourceSnapshot } from "../../../../packages/runtimes/ulvia-provider-server/tests/stores/repository/authoring/fixture";
import { receiverPreload } from "./receiver-preload";

const enabled = process.env.ULVIA_RUN_PUBLICATION_DIAGNOSTICS === "1" ? test : test.skip;
enabled(
    "real HTTP SDK preserves a receiver refusal, permits source correction and installs the exact release",
    async () => {
        const images = {
            edge: process.env.ULVIA_INSTANCE_EDGE_DOCKER_IMAGE!,
            provider: process.env.ULVIA_INSTANCE_PROVIDER_DOCKER_IMAGE!,
        };
        if (!images.edge || !images.provider) {
            throw new Error("Publication diagnostics journey requires exact Edge and Provider images");
        }
        const stack = await instanceContainers(images, undefined, receiverPreload);
        let connection: Awaited<ReturnType<typeof connectClient>> | undefined;
        try {
            connection = await connectClient(stack.cmsUrl, stack.administrator);
            const authoring = (capability: string, input: Record<string, unknown> = {}) =>
                connection!.call("ulvia/cms.authoring", capability, input);
            await authoring("configure-connection", { token: stack.repository.pat.token });
            await authoring("claim-namespace", { namespace: "diagnostics.test" });
            const initial = await connection.call("ulvia/cms.installations", "list-collection-installations");
            const source = JSON.parse(sourceSnapshot("1.0.0", "diagnostics.test"));
            const style = source.files.find((file: { path: string }) => file.path.endsWith("/style.css"));
            style.content = ":scope { display: grid; }";
            const prepared = await authoring("prepare-collection", { sourceJson: JSON.stringify(source) });
            expect(prepared).toMatchObject({ valid: true, preflight: "complete" });
            const input = { preparationId: prepared.preparationId, expectedDigest: prepared.digest };
            const refused = await publicationRefusal(authoring("publish-collection", input));
            expect(refused).toMatchObject({ code: "INVALID_INPUT", status: 422 });
            const diagnostic = refused.output.publicationDiagnostic;
            expect(diagnostic).toMatchObject({
                code: "compilation_failed",
                issues: [
                    {
                        code: "collection.style.grid_unsupported",
                        path: style.path,
                        message: expect.stringContaining("display: block"),
                    },
                ],
            });
            const { operationId } = await connection.client.call<{ operationId: string }>(
                "ulvia/cms.authoring",
                "publish-collection-operation",
                input,
                { idempotencyKey: "publication-refusal" },
            );
            let failed: { status: string; errorCode?: string; errorOutput?: unknown } = { status: "queued" };
            for (let attempt = 0; attempt < 80; attempt++) {
                failed = await authoring("get-publication-operation", { ...input, operationId });
                if (["succeeded", "failed"].includes(failed.status)) {
                    break;
                }
                await Bun.sleep(200);
            }
            expect(failed).toMatchObject({
                status: "failed",
                errorCode: "INVALID_INPUT",
                errorOutput: { publicationDiagnostic: diagnostic },
            });
            expect(
                await authoring("get-collection-sources", {
                    namespace: "diagnostics.test",
                    collectionId: "diagnostics.test/sample",
                    version: "1.0.0",
                }),
            ).toBeNull();
            expect(await connection.call("ulvia/cms.installations", "list-collection-installations")).toEqual(initial);
            style.content = ":scope { display: block; }";
            const corrected = await authoring("prepare-collection", { sourceJson: JSON.stringify(source) });
            expect(corrected.valid).toBe(true);
            expect(corrected.digest).not.toBe(prepared.digest);
            expect(
                await authoring("publish-collection", {
                    preparationId: corrected.preparationId,
                    expectedDigest: corrected.digest,
                }),
            ).toMatchObject({ added: true, digest: corrected.digest });
            const retained = await authoring("get-collection-sources", {
                namespace: "diagnostics.test",
                collectionId: "diagnostics.test/sample",
                version: "1.0.0",
            });
            expect(retained.releaseDigest).toBe(corrected.digest);
            const installed = await connection.call("ulvia/cms.installations", "install-collection", {
                expectedRevision: initial.revision,
                targets: [
                    {
                        repositoryId: corrected.repositoryId,
                        publisherId: "diagnostics.test",
                        collectionId: "diagnostics.test/sample",
                        version: "1.0.0",
                        digest: corrected.digest,
                        approvedBrowserRiskDigest: corrected.approvedBrowserRiskDigest,
                    },
                ],
            });
            expect(installed.items.some((entry: { digest: string }) => entry.digest === corrected.digest)).toBe(true);
            expect(await connection.call("ulvia/cms.installations", "list-collection-installations")).toEqual(
                installed,
            );
        } catch (cause) {
            throw new Error(`${String(cause)}\n${await stack.diagnostics()}`, { cause });
        } finally {
            try {
                await connection?.close();
            } finally {
                await stack.close();
            }
        }
    },
    240_000,
);
