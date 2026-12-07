import { expect, test } from "bun:test";
import { authoringTransport } from "./transport";
import type { RepositoryAuthoring } from "@bernouy/repository/repository/authoring";
import { CollectionPublicationRecoveryError } from "@bernouy/repository/repository/authoring";
import { DefaultProviderCapabilityDispatcher } from "@bernouy/ulvia-provider";
import { mountAuthoringForTest } from "./mount";
import { officialContract, resolvedContract, invokeHttp } from "../../execution/messages/fixtures";

const preparationId = "c9ddc861-4e76-48cb-8188-7cfa4a94a11d";
const digest = `sha256:${"a".repeat(64)}`;
test.each(["contract", "provider-manifest"] as const)(
    "%s authoring round trips through admitted HTTP schemas and enforces signed administrator authority",
    async (kind) => {
        const contract = await resolvedContract("ulvia/cms.authoring");
        const field = kind === "contract" ? "contractId" : "providerId";
        const coordinate = { publisherId: "community", version: "1.0.0", [field]: "community/notes" };
        const dispatcher = new DefaultProviderCapabilityDispatcher();
        const fake = {
            prepareArtifact: async () => ({
                ...coordinate,
                preparationId,
                digest,
                sourceDigest: digest,
                repositoryId: "local",
                diagnostics: [],
            }),
            publishArtifact: async () => ({ ...coordinate, kind, digest, repositoryId: "local", added: true }),
            artifactSources: async () => ({ sourceJson: "{}", releaseDigest: digest }),
        } as unknown as RepositoryAuthoring;
        await mountAuthoringForTest(dispatcher, fake);
        const prepare = await invokeHttp(contract, dispatcher, `prepare-${kind}`, { sourceJson: "{}" });
        expect(prepare.status).toBe(200);
        expect(await prepare.json()).toMatchObject({
            valid: true,
            preparationId,
            [field]: "community/notes",
        });
        const publish = await invokeHttp(contract, dispatcher, `publish-${kind}`, {
            preparationId,
            expectedDigest: digest,
        });
        expect(publish.status).toBe(200);
        expect(await publish.json()).toMatchObject({ kind, digest });
        const source = await invokeHttp(contract, dispatcher, `get-${kind}-sources`, {
            namespace: "community",
            [field]: "community/notes",
            version: "1.0.0",
        });
        expect(source.status).toBe(200);
        expect(await source.json()).toMatchObject({ releaseDigest: digest });
        const admission = await officialContract("ulvia/cms.authoring");
        const signed = await authoringTransport(fake);
        for (const capabilityId of [`prepare-${kind}`, `publish-${kind}`, `get-${kind}-sources`]) {
            const capability = admission.release.capabilities.find(({ id }) => id === capabilityId)!;
            expect(capability.access).toBe("admin");
            expect(capability.bindings.every(({ transport }) => transport === "http")).toBe(true);
            const input = capabilityId.startsWith("prepare-")
                ? { sourceJson: "{}" }
                : capabilityId.startsWith("publish-")
                  ? { preparationId, expectedDigest: digest }
                  : { namespace: "community", [field]: "community/notes", version: "1.0.0" };
            const accepted = await signed.call(capabilityId, input);
            expect(accepted.status).toBe(200);
            await accepted.body?.cancel();
            expect((await signed.call(capabilityId, input, { authenticated: false })).status).toBe(401);
            expect((await signed.call(capabilityId, input, { claims: { actorKind: "user" } })).status).toBe(403);
            expect((await signed.call(capabilityId, input, { claims: { instanceId: "foreign" } })).status).toBe(401);
        }
    },
);
test.each(["contract", "provider-manifest"] as const)(
    "%s source-retention recovery retains its exact capability-specific retry instruction",
    async (kind) => {
        const dispatcher = new DefaultProviderCapabilityDispatcher();
        await mountAuthoringForTest(dispatcher, {
            publishArtifact: async () => {
                throw new CollectionPublicationRecoveryError(
                    preparationId,
                    digest,
                    "sources-pending",
                    { cause: new Error("internal secret diagnostic") },
                    kind,
                );
            },
        } as unknown as RepositoryAuthoring);
        const result = await invokeHttp(await resolvedContract("ulvia/cms.authoring"), dispatcher, `publish-${kind}`, {
            preparationId,
            expectedDigest: digest,
        });
        expect(result.status).toBe(503);
        const body = await result.json();
        expect(body.error.output).toMatchObject({ publicationState: "sources-pending", preparationId, digest });
        expect(body.error.output.message).toContain(`Retry publish-${kind}`);
        expect(body.error.output.message).not.toContain("internal secret diagnostic");
    },
);
