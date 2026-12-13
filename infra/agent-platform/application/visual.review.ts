import { join, resolve } from "node:path";
import type { CaptureMetadata } from "@bernouy/content/captures";
import { expect } from "bun:test";
import { encodeHttpParameter } from "@bernouy/ulvia-sources/language/bindings";
const root = resolve(import.meta.dir, "../../../artifacts/agent-system/visual");
const config = await Bun.file(join(root, "configuration.json")).json();
const credentials = await Bun.file(join(root, "administrator.json")).json();
if (config.origin !== "http://agent-visual.localhost:18800") {
    throw new Error("This review only reads the isolated visual fixture");
}
const headers = { host: new URL(config.origin).host, origin: config.origin, "content-type": "application/json" };
const login = await fetch("http://127.0.0.1:18800/.cms/call/ulvia/cms.access/login-password", {
    method: "POST",
    headers,
    body: JSON.stringify(credentials),
});
expect(login.status).toBe(200);
const cookie = login.headers
    .getSetCookie()
    .map((value) => value.split(";")[0])
    .join("; ");
await login.body?.cancel();
const { conversationId } = await Bun.file(join(root, "design-conversation.json")).json();
const response = await fetch("http://127.0.0.1:18800/.cms/call/ulvia/agents/agents/conversations/get", {
    method: "QUERY",
    headers: { ...headers, cookie },
    body: JSON.stringify({ conversationId }),
});
expect(response.status).toBe(200);
const conversation = await response.json();
const run = conversation.runs.at(-1);
expect(run.state).toBe("succeeded");
const grants = JSON.parse(run.events.find((event: { type: string }) => event.type === "authority.grants").text);
expect(
    grants
        .map((grant: { contractId: string; capabilityId: string }) => `${grant.contractId}/${grant.capabilityId}`)
        .sort(),
).toEqual(
    [
        "ulvia/cms.authoring/get-connection",
        "ulvia/cms.authoring/list-namespaces",
        "ulvia/cms.authoring/get-collection-sources",
        "ulvia/cms.authoring/prepare-collection",
        "ulvia/cms.authoring/list-preparations",
        "ulvia/cms.authoring/capture-prepared-example",
        "ulvia/cms.installations/list-collection-installations",
        "ulvia/cms.content/pages.capture",
        "ulvia/cms.content/examples.capture",
    ].sort(),
);
const receipts = run.events
    .filter((event: { type: string }) => event.type === "capability.result")
    .flatMap((event: { text: string }) => {
        try {
            return [JSON.parse(event.text)];
        } catch {
            return [];
        }
    });
const candidate = receipts
    .filter(
        (receipt: { capabilityId: string; result: { valid?: boolean } }) =>
            receipt.capabilityId === "prepare-collection" && receipt.result.valid,
    )
    .at(-1)?.result;
expect(candidate?.preparationId).toBeDefined();
expect(candidate.collectionId).toStartWith("courtside-lab/");
const captures: CaptureMetadata[] = receipts
    .filter((receipt: { capabilityId: string }) => receipt.capabilityId === "capture-prepared-example")
    .map((receipt: { result: CaptureMetadata }) => receipt.result)
    .filter(
        (capture: CaptureMetadata) =>
            capture.source.kind === "prepared-example" &&
            capture.source.revision === candidate.preparationId &&
            capture.source.releaseDigest === candidate.digest,
    );
const desktop = captures.findLast((capture) => capture.width >= 1200);
const mobile = captures.findLast((capture) => capture.width >= 320 && capture.width <= 480);
expect(desktop).toBeDefined();
expect(mobile).toBeDefined();
for (const [index, capture] of [desktop!, mobile!].entries()) {
    const image = await fetch(
        `http://127.0.0.1:18800/.cms/call/ulvia/cms.content/captures/image?captureId=${encodeHttpParameter({ type: "string", maxLength: 36, format: "uuid" }, capture.captureId)}`,
        {
            headers: { ...headers, cookie },
            signal: AbortSignal.timeout(30000),
        },
    );
    if (!image.ok) {
        throw new Error(`Independent capture read refused (${image.status}): ${(await image.text()).slice(0, 1000)}`);
    }
    expect(image.headers.get("content-type")).toStartWith("image/png");
    const png = new Uint8Array(await image.arrayBuffer());
    expect(png.length).toBe(capture.byteLength);
    expect(`sha256:${new Bun.CryptoHasher("sha256").update(png).digest("hex")}`).toBe(capture.digest);
    const header = new DataView(png.buffer, png.byteOffset, png.byteLength);
    expect(header.getUint32(16)).toBe(capture.width);
    expect(header.getUint32(20)).toBe(capture.height);
    await Bun.write(join(root, `design-preview-${index}.png`), png);
}
const proof = {
    preparationVerified: true,
    conversationId,
    runState: run.state,
    candidate,
    captures: [desktop, mobile],
    imageInputs: run.events.filter((event: { type: string }) => event.type === "image.attached").length,
    publicationGranted: false,
    installationGranted: false,
    pageMutationGranted: false,
};
await Bun.write(join(root, "design-independent-review.json"), JSON.stringify(proof, null, 2));
console.log(
    JSON.stringify({
        preparationVerified: true,
        runState: run.state,
        preparationId: candidate.preparationId,
        digest: candidate.digest,
        desktop: desktop!.width,
        mobile: mobile!.width,
        imageInputs: proof.imageInputs,
    }),
);
