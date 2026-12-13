import { expect } from "bun:test";
import { resolve, join } from "node:path";
import { nativeRequest, administrator, mintToken, revokeToken, sdk } from "../backend/gateway";
import { instanceBridge } from "../backend/bridge/instance";
import type { LabConfig, Page } from "../backend/types";
const root = resolve(import.meta.dir, "../../../artifacts/agent-lab");
const config = (await Bun.file(join(root, "config.json")).json()) as LabConfig;
const credentials = await Bun.file(join(root, "administrator.json")).json();
const response = await nativeRequest(config, "/.cms/call/ulvia/cms.access/login-password", {
    method: "POST",
    headers: { origin: config.origin, "content-type": "application/json" },
    body: JSON.stringify({ email: credentials.email, password: credentials.password }),
});
expect(response.ok).toBe(true);
const cookie = response.headers
    .getSetCookie()
    .map((value) => value.split(";")[0])
    .join("; ");
await response.body?.cancel();
const owner = await administrator(config, cookie);
const token = await mintToken(config, cookie);
const client = sdk(config, token.token);
const pending: boolean[] = [];
const events: { type: string; value: unknown }[] = [];
const controller = new AbortController();
const bridge = instanceBridge(
    client,
    {
        async authorize() {
            expect(await administrator(config, cookie)).toBe(owner);
        },
        async event(type, value) {
            events.push({ type, value });
        },
        async pending(value) {
            pending.push(value);
        },
        abort() {
            controller.abort();
        },
    },
    controller.signal,
);
let created: Page | undefined;
try {
    const before = await Promise.all(
        config.pages!.map((page) => client.call<Page>("ulvia/cms.content", "pages.get", { id: page.id })),
    );
    const suffix = crypto.randomUUID();
    created = (await bridge("call", [
        "ulvia/cms.content",
        "pages.create",
        { path: `/sdk-proof-${suffix}`, title: "SDK bridge proof" },
    ])) as Page;
    const readBack = await client.call<Page>("ulvia/cms.content", "pages.get", { id: created.id });
    expect(readBack.visible).toBe(false);
    expect(readBack.title).toBe("SDK bridge proof");
    await expect(
        bridge("call", [
            "ulvia/cms.content",
            "pages.update",
            { id: created.id, expectedRevision: readBack.revision, title: "Must not persist" },
            { origin: "https://foreign.example" },
        ]),
    ).rejects.toThrow("idempotencyKey");
    expect(await client.call("ulvia/cms.content", "pages.get", { id: created.id })).toEqual(readBack);
    await expect(
        bridge("call", [
            "ulvia/cms.content",
            "pages.update",
            { id: created.id, expectedRevision: readBack.revision + 1, title: "Must not persist" },
        ]),
    ).rejects.toThrow();
    expect(await client.call("ulvia/cms.content", "pages.get", { id: created.id })).toEqual(readBack);
    expect(controller.signal.aborted).toBe(true);
    expect(
        await Promise.all(config.pages!.map((page) => client.call("ulvia/cms.content", "pages.get", { id: page.id }))),
    ).toEqual(before);
    // Independent harness cleanup follows read-back; the aborted run is never resumed.
    await client.call("ulvia/cms.content", "pages.delete", { id: created.id, expectedRevision: readBack.revision });
    created = undefined;
    expect(pending).toEqual([true, false, true]);
    await Bun.write(
        join(root, "validation/sdk-native.json"),
        JSON.stringify(
            {
                passed: true,
                createdDraftAndReadBack: true,
                staleRevisionRefusedWithoutMutation: true,
                responseErrorFencedTheRun: true,
                independentHarnessCleanup: true,
                foreignOriginOverrideRefusedWithoutMutation: true,
                preexistingDraftsUnchanged: true,
                temporaryDraftDeleted: true,
                pendingTransitions: pending,
                events: events.map((event) => ({
                    type: event.type,
                    ...(event.value as Record<string, unknown>),
                    result: undefined,
                })),
            },
            null,
            2,
        ),
    );
    console.log(
        "PASS: SDK bridge draft creation, uncertain-response fence, independent refusal read-back and owned harness cleanup",
    );
} finally {
    if (created) {
        const current = await client.call<Page>("ulvia/cms.content", "pages.get", { id: created.id });
        await client.call("ulvia/cms.content", "pages.delete", { id: created.id, expectedRevision: current.revision });
    }
    await revokeToken(config, cookie, token.metadata.id);
}
