import { expect, test } from "bun:test";
import { installationsFeature } from "@bernouy/repository/features/installations";
import { invokeHttp, resolvedContract } from "../../../messages/fixtures";
import { blocId, refusalFixture } from "./fixture";

test.each(["install-collection", "install-collections"])(
    "%s preserves an unexported import as nonretryable INVALID_INPUT without mutation",
    async (capability) => {
        const f = await refusalFixture();
        const before = await f.storage.readSite("default");
        const response = await invokeHttp(
            await resolvedContract("ulvia/cms.installations"),
            f.dispatcher,
            capability,
            f.input,
            "en",
        );
        expect(response.status).toBe(422);
        const value = await response.json();
        expect(value.error).toMatchObject({
            code: "INVALID_INPUT",
            output: {
                reason: "DEPENDENCY_NOT_EXPORTED",
                collectionId: "ulvia/consumer",
                dependencyCollectionId: "ulvia/foundation",
                resourceKind: "blocs",
                resourceId: blocId,
            },
        });
        expect(value.error.output.message).toContain("does not export");
        const errors = installationsFeature.capabilities.find(({ id }) => id === capability)!.errors!;
        if (!("INVALID_INPUT" in errors)) {
            throw new Error("Installation must declare INVALID_INPUT");
        }
        expect(errors.INVALID_INPUT.retryable).toBe(false);
        expect(await f.storage.readSite("default")).toEqual(before);
        expect(await f.storage.readSite("other")).toEqual({ revision: 0, installations: [] });
    },
);

test("long valid resource identities remain actionable and localized without leaking diagnostics", async () => {
    const resourceId = `ulvia--foundation--${"x".repeat(480)}`;
    const f = await refusalFixture(false, resourceId);
    const response = await invokeHttp(
        await resolvedContract("ulvia/cms.installations"),
        f.dispatcher,
        "install-collections",
        f.input,
        "fr",
    );
    expect(response.status).toBe(422);
    const value = await response.json();
    expect(value.error.output.resourceId).toBe(resourceId);
    expect(value.error.output.message).toContain("n’exporte pas");
    expect(value.error.output.message.length).toBeLessThanOrEqual(2048);
    expect((await f.store.snapshot("default")).revision).toBe(1);
});
