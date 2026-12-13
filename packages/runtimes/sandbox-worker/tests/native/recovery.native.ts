import { expect } from "bun:test";
import { rm } from "node:fs/promises";
import { nativeWorkerFixture } from "./fixture.native";
const receipt = Bun.argv[2];
if (!receipt?.startsWith("/")) {
    throw new Error("An exact immutable workstation receipt is required");
}
const f = await nativeWorkerFixture(receipt);
const identity = { owner: "recovery-proof/provider-a", id: crypto.randomUUID() };
const signal = () => AbortSignal.timeout(300000);
let mutations = 0,
    created = false;
const bridge = async (method: string, args: unknown[]) => {
    if (method !== "call") {
        throw new Error("Unexpected bridge");
    }
    if (args[1] === "increment") {
        mutations++;
        return mutations;
    }
    if (args[1] === "read") {
        return mutations;
    }
    throw new Error("Unexpected capability");
};
try {
    await f.start();
    const active = await f.client.create(identity, signal());
    created = true;
    console.log("stage: stream 1024 scoped RPC calls without accumulating output");
    const streamed = await f.client.execute(
        identity,
        active.incarnation,
        crypto.randomUUID(),
        `const chunk='x'.repeat(90000);for(let i=0;i<1024;i++)await ulvia.call('fixture','read',{chunk});globalThis.streamProof=1024;console.log('Streamed RPC remains healthy');`,
        bridge,
        signal(),
        undefined,
        (await f.client.sequence(identity, signal())).nextSequence,
    );
    expect(streamed.error).toBeNull();
    expect(streamed.output).toContain("Streamed RPC remains healthy");
    expect((await f.client.get(identity, signal())).state).toBe("active");
    console.log("stage: imported top-level SDK refusal preserves VM and its heap");
    const imported = await f.client.execute(
        identity,
        active.incarnation,
        crypto.randomUUID(),
        `globalThis.scopeProof=42;await Bun.write('/workspace/import-scope.mjs',"console.log('unscoped module output');await ulvia.call('fixture','increment',{});");await import('/workspace/import-scope.mjs');`,
        bridge,
        signal(),
        undefined,
        (await f.client.sequence(identity, signal())).nextSequence,
    );
    expect(imported.error).toContain("refused before dispatch");
    expect(mutations).toBe(0);
    expect((await f.client.get(identity, signal())).state).toBe("active");
    const scoped = await f.client.execute(
        identity,
        active.incarnation,
        crypto.randomUUID(),
        `if(globalThis.scopeProof!==42)throw Error('Heap lost');await Bun.write('/workspace/scoped-helper.mjs',"export async function inspect(sdk){return sdk.call('fixture','read',{});}");const helper=await import('/workspace/scoped-helper.mjs');if(await helper.inspect(ulvia)!==0)throw Error('Unexpected count');console.log('Explicit scoped helper works');`,
        bridge,
        signal(),
        undefined,
        (await f.client.sequence(identity, signal())).nextSequence,
    );
    expect(scoped.error).toBeNull();
    expect(scoped.output).toContain("Explicit scoped helper works");
    const sequence = await f.client.sequence(identity, signal());
    const firstId = crypto.randomUUID();
    console.log("stage: dispatch mutation then interrupt its response");
    await expect(
        f.client.execute(
            identity,
            active.incarnation,
            firstId,
            "await Bun.write('/workspace/interrupted-proof.txt','1');const p=Bun.spawn(['/bin/sync']);if(await p.exited)throw Error('Flush failed');await ulvia.call('fixture','increment',{});globalThis.lostMemoryProof=42;await new Promise(()=>{});",
            bridge,
            AbortSignal.timeout(10000),
            undefined,
            sequence.nextSequence,
        ),
    ).rejects.toThrow();
    const deadline = Date.now() + 60000;
    let failed = await f.client.get(identity, signal());
    while (failed.state !== "failed" && Date.now() < deadline) {
        await Bun.sleep(100);
        failed = await f.client.get(identity, signal());
    }
    expect(failed.state).toBe("failed");
    expect(mutations).toBe(1);
    console.log("stage: failed compute stopped; recover exact retained disk");
    const recovered = await f.client.recover(identity, failed.incarnation, failed.revision, signal());
    expect(recovered.incarnation).toBeGreaterThan(failed.incarnation);
    const next = await f.client.sequence(identity, signal());
    const result = await f.client.execute(
        identity,
        recovered.incarnation,
        crypto.randomUUID(),
        "if(globalThis.lostMemoryProof!==undefined)throw Error('Old heap survived cold recovery');if(await Bun.file('/workspace/interrupted-proof.txt').text()!=='1')throw Error('File lost');const n=await ulvia.call('fixture','read',{});if(n!==1)throw Error('Mutation repeated');console.log('Retained file, one mutation, fresh heap and current bridge verified');",
        bridge,
        signal(),
        undefined,
        next.nextSequence,
    );
    expect(result.error).toBeNull();
    expect(result.output).toContain("one mutation");
    expect(mutations).toBe(1);
    await expect(
        f.client.execute(
            identity,
            failed.incarnation,
            firstId,
            "throw Error('must never run')",
            bridge,
            signal(),
            undefined,
            sequence.nextSequence,
        ),
    ).rejects.toThrow();
    expect(mutations).toBe(1);
    console.log(
        JSON.stringify({
            passed: true,
            streamedRpcCalls: 1024,
            streamedPayloadBytes: 1024 * 90000,
            mutations,
            filesRetained: true,
            staleExecutionRefused: true,
            incarnation: recovered.incarnation,
            directory: f.directory,
        }),
    );
} finally {
    if (created) {
        const current = await f.client.get(identity, signal()).catch(() => null);
        if (current) {
            await f.client.remove(identity, current.incarnation, current.revision, signal());
        }
    }
    await f.cleanup();
    await rm(f.directory, { recursive: true, force: true });
}
