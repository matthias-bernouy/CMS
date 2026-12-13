import { expect } from "bun:test";
import { nativeWorkerFixture } from "./fixture.native";
const receipt = Bun.argv[2];
if (!receipt?.startsWith("/")) {
    throw new Error("An absolute immutable workstation receipt is required");
}
const f = await nativeWorkerFixture(receipt, Bun.argv[3]),
    identity = { owner: "instance-tools/provider-a", id: crypto.randomUUID() };
const signal = () => AbortSignal.timeout(180000);
let calls = 0;
const bridge = async () => {
    calls++;
    return { proof: 42 };
};
try {
    process.stdout.write("stage: worker start\n");
    await f.start();
    const active = await f.client.create(identity, signal());
    const tools = await f.client.execute(
        identity,
        active.incarnation,
        crypto.randomUUID(),
        `
        for(const command of [['node','--version'],['python3','--version'],['git','--version'],['cc','--version'],['bash','--version'],['tsc','--version'],['biome','--version']]){
            const p=Bun.spawn(command,{stdout:'pipe',stderr:'pipe'});const text=await new Response(p.stdout).text();if(await p.exited)throw new Error('Tool failed: '+command[0]);console.log(command[0]+': '+text.split('\\n')[0]);
        }
        const z=await import('zod');const y=await import('yaml');const dom=await import('linkedom');console.log(z.z.string().parse('libraries-ok'),y.parse('value: 42').value,dom.parseHTML('<p>ok</p>').document.querySelector('p').textContent);
        const p=Bun.spawn(['ulvia','search','pages'],{stdout:'pipe',stderr:'pipe'});console.log(await new Response(p.stdout).text());const sdkError=await new Response(p.stderr).text();if(await p.exited)throw new Error('SDK CLI failed: '+sdkError);
        const catalogue=Bun.spawn(['ulvia-env','describe'],{stdout:'pipe'});globalThis.catalogue=JSON.parse(await new Response(catalogue.stdout).text());if(await catalogue.exited)throw new Error('Catalogue failed');
        const spec=globalThis.catalogue.libraries.find(x=>x.name==='zod');const add=Bun.spawn(['ulvia-env','add',spec.name+'@'+spec.version],{stdout:'pipe',stderr:'pipe'});console.log(await new Response(add.stdout).text());if(await add.exited)throw new Error('Offline library binding failed');
        let denied=false;try{await Bun.write('/etc/ulvia-escape','no');}catch{denied=true;}if(!denied)throw new Error('System image is writable');
        const fs=await import('node:fs/promises');if((await fs.readdir('/sys/class/net')).some(x=>x!=='lo'))throw new Error('Unexpected guest network');
        if(await Bun.file('/var/run/docker.sock').exists()||await Bun.file('/dev/kvm').exists())throw new Error('Host control device exposed');
        globalThis.proof=42;await Bun.write('/workspace/persistent.txt','saved-tools');console.log('isolation-ok');
    `,
        bridge,
        signal(),
    );
    await Bun.write(f.directory + "/tools-result.json", JSON.stringify(tools));
    expect(tools.error).toBeNull();
    expect(tools.output).toContain("libraries-ok");
    expect(tools.output).toContain("isolation-ok");
    expect(tools.output).toContain('"proof":42');
    expect(calls).toBe(1);
    process.stdout.write("stage: tools passed\n");
    const oldCli = await f.client.execute(
        identity,
        1,
        crypto.randomUUID(),
        "globalThis.staleCli=Bun.spawn(['/bin/sh','-c','sleep 2; ulvia contracts'],{stdout:'pipe',stderr:'pipe'});",
        bridge,
        signal(),
    );
    expect(oldCli.error).toBeNull();
    const deniedCli = await f.client.execute(
        identity,
        1,
        crypto.randomUUID(),
        "await Bun.sleep(3000);if(await globalThis.staleCli.exited===0)throw new Error('Old CLI channel was reused');console.log('old-cli-refused');",
        bridge,
        signal(),
    );
    expect(deniedCli.error).toBeNull();
    expect(deniedCli.output).toContain("old-cli-refused");
    expect(calls).toBe(1);
    process.stdout.write("stage: old CLI refused\n");
    await f.client.suspend(identity, 1, signal());
    process.stdout.write("stage: saved\n");
    await f.stop();
    await f.start();
    const restored = await f.client.resume(identity, 1, signal());
    process.stdout.write("stage: resumed\n");
    const result = await f.client.execute(
        identity,
        restored.incarnation,
        crypto.randomUUID(),
        "console.log({value:globalThis.proof,file:await Bun.file('/workspace/persistent.txt').text()});const p=Bun.spawn(['ulvia','contracts'],{stdout:'pipe',stderr:'pipe'});console.log(await new Response(p.stdout).text());if(await p.exited)throw new Error('Restored CLI failed');",
        bridge,
        signal(),
    );
    expect(result.error).toBeNull();
    expect(result.output).toContain("42");
    expect(result.output).toContain("saved-tools");
    expect(calls).toBe(2);
    process.stdout.write("stage: restored CLI passed\n");
    let ready!: () => void;
    const checkpoint = new Promise<void>((resolve) => {
            ready = resolve;
        }),
        uncertainId = crypto.randomUUID();
    const interrupted = f.client
        .execute(
            identity,
            restored.incarnation,
            uncertainId,
            "await ulvia.call('stage-before-write');await Bun.write('/workspace/persistent.txt','latest-before-crash');await ulvia.call('stage-after-write');const p=Bun.spawn(['/bin/sync'],{stdout:'pipe',stderr:'pipe'});if(await p.exited)throw new Error('flush failed');await ulvia.call('crash-ready');await new Promise(()=>{});",
            async (_method, args) => {
                process.stdout.write("stage: " + String(args[0]) + "\n");
                if (args[0] === "crash-ready") {
                    ready();
                }
                return null;
            },
            signal(),
        )
        .then(
            () => false,
            () => true,
        );
    await Promise.race([
        checkpoint,
        Bun.sleep(30000).then(() => {
            throw new Error("Crash checkpoint not reached");
        }),
    ]);
    await f.crash();
    expect(await interrupted).toBe(true);
    await f.start();
    const failed = await f.client.get(identity, signal());
    expect(failed.state).toBe("failed");
    await expect(f.client.resume(identity, failed.incarnation, signal())).rejects.toThrow("RECOVERY_REQUIRED");
    const recovered = await f.client.recover(identity, failed.incarnation, failed.revision, signal());
    await expect(
        f.client.execute(
            identity,
            recovered.incarnation,
            uncertainId,
            "await Bun.write('/workspace/persistent.txt','replayed');",
            bridge,
            signal(),
        ),
    ).rejects.toThrow();
    const disk = await f.client.execute(
        identity,
        recovered.incarnation,
        crypto.randomUUID(),
        "console.log({memory:typeof globalThis.proof,file:await Bun.file('/workspace/persistent.txt').text()});",
        bridge,
        signal(),
    );
    expect(disk.error).toBeNull();
    expect(disk.output).toContain("undefined");
    expect(disk.output).toContain("latest-before-crash");
    const current = await f.client.get(identity, signal());
    await f.client.remove(identity, current.incarnation, current.revision, signal());
    process.stdout.write(
        JSON.stringify({
            passed: true,
            directory: f.directory,
            tools,
            restored: result,
            recovered: disk,
            staleCliRefused: true,
            uncertainExecutionNotRepeated: true,
        }) + "\n",
    );
} catch (error) {
    await Bun.write(
        f.directory + "/failure.json",
        JSON.stringify({ error: error instanceof Error ? error.stack : String(error) }),
    );
    await f.crash().catch(() => {});
    await f.start().catch(() => {});
    throw error;
} finally {
    await f.cleanup();
}
