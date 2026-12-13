import { expect } from "bun:test";
import { nativeWorkerFixture } from "./fixture.native";
const receipt = Bun.argv[2];
if (receipt && !receipt.startsWith("/")) {
    throw new Error("An exact absolute image receipt is required");
}
const idleMilliseconds = Bun.argv[3] === undefined ? 900000 : Number(Bun.argv[3]);
if (!Number.isSafeInteger(idleMilliseconds) || idleMilliseconds < 60000 || idleMilliseconds > 900000) {
    throw new Error("Idle duration must remain within worker policy bounds");
}
const f = await nativeWorkerFixture(receipt);
f.config.limits.idleMilliseconds = idleMilliseconds;
await Bun.write(f.file, JSON.stringify(f.config));
const identity = { owner: "instance-idle/provider-a", id: crypto.randomUUID() },
    signal = () => AbortSignal.timeout(360000);
try {
    console.log("stage: worker start or restart");
    await f.start();
    const active = await f.client.create(identity, signal());
    await f.client.execute(
        identity,
        active.incarnation,
        crypto.randomUUID(),
        "globalThis.idleValue=42; await Bun.write('/workspace/idle.txt','retained-after-15-minutes');",
        async () => null,
        signal(),
    );
    console.log("stage: waiting for automatic idle save");
    const before = await f.client.get(identity, signal()),
        started = Date.now();
    for (;;) {
        const current = await f.client.get(identity, signal());
        expect(current.lastActivityAt).toBe(before.lastActivityAt);
        if (current.state === "suspended") {
            break;
        }
        if (Date.now() - started > idleMilliseconds + 360000) {
            throw new Error("Automatic hibernation did not complete within its operation budget");
        }
        if (current.state === "failed") {
            throw new Error(`Automatic hibernation failed: ${current.failure}`);
        }
        await Bun.sleep(1000);
    }
    const elapsed = Date.now() - started;
    console.log(JSON.stringify({ stage: "automatic idle save completed", elapsedMilliseconds: elapsed }));
    expect(elapsed).toBeGreaterThanOrEqual(idleMilliseconds - 1000);
    expect((await f.client.status(signal())).active).toBe(0);
    await f.stop();
    console.log("stage: worker start or restart");
    await f.start();
    console.log("stage: restoring automatic snapshot");
    const restored = await f.client.resume(identity, active.incarnation, signal());
    const result = await f.client.execute(
        identity,
        restored.incarnation,
        crypto.randomUUID(),
        "console.log({value:globalThis.idleValue,file:await Bun.file('/workspace/idle.txt').text()});",
        async () => null,
        signal(),
    );
    expect(result.output).toContain("42");
    expect(result.output).toContain("retained-after-15-minutes");
    process.stdout.write(
        JSON.stringify({ passed: true, elapsedMilliseconds: elapsed, directory: f.directory, output: result.output }) +
            "\n",
    );
    const current = await f.client.get(identity, signal());
    await f.client.remove(identity, current.incarnation, current.revision, signal());
} finally {
    const current = await f.client.get(identity, signal()).catch(() => null);
    if (current && current.state !== "deleted") {
        await f.client.remove(identity, current.incarnation, current.revision, signal());
    }
    await f.cleanup();
}
