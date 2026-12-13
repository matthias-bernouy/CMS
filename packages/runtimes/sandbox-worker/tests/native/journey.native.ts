import { expect } from "bun:test";
import { join } from "node:path";
import { nativeWorkerFixture } from "./fixture.native";
import { certificates } from "../certificates.fixture";
import { WorkspaceWorkerClient, connectWorkspaceWorker } from "@bernouy/sandbox/worker";
const f = await nativeWorkerFixture();
const tls = Bun.argv.includes("--tls") ? await certificates() : null;
let client = f.client;
if (tls) {
    await Bun.write(
        f.file,
        JSON.stringify({
            ...f.config,
            listen: {
                kind: "tls",
                host: "127.0.0.1",
                port: tls.port,
                certificateFile: tls.file("server.crt"),
                privateKeyFile: tls.file("server.key"),
                caFile: tls.file("ca.crt"),
                clients: [{ principal: "native-provider", fingerprint256: tls.clientFingerprint }],
            },
        }),
    );
    const endpoint = {
        kind: "tls" as const,
        host: "127.0.0.1",
        port: tls.port,
        serverName: "localhost",
        ca: await tls.text("ca.crt"),
        certificate: await tls.text("client.crt"),
        privateKey: await tls.text("client.key"),
    };
    client = new WorkspaceWorkerClient((abort) => connectWorkspaceWorker(endpoint, abort));
}
const signal = () => AbortSignal.timeout(60000);
const identity = { owner: "instance-a/provider-installation-a", id: crypto.randomUUID() };
const bridge = async () => ({ value: 42 });
try {
    await f.start(client);
    const admitted = await client.status(signal());
    client.pin({
        workerId: String(admitted.workerId),
        hostId: String(admitted.hostId),
        imageDigest: String(admitted.imageDigest),
    });
    await client.create(identity, signal());
    const first = await client.execute(
        identity,
        1,
        crypto.randomUUID(),
        "globalThis.proof=42;const fs=await import('node:fs/promises');await fs.writeFile('retained.txt','worker-restart');const p=Bun.spawn(['/bin/echo','subprocess-ok'],{stdout:'pipe'});console.log(await new Response(p.stdout).text());if(await p.exited)throw new Error('subprocess failed');console.log(await ulvia.call('proof'));",
        bridge,
        signal(),
    );
    expect(first.output).toContain("subprocess-ok");
    expect(first.output).toContain("42");
    await f.stop();
    await f.start(client);
    expect((await client.get(identity, signal())).state).toBe("suspended");
    expect((await client.resume(identity, 1, signal())).incarnation).toBe(2);
    const restored = await client.execute(
        identity,
        2,
        crypto.randomUUID(),
        "console.log({variable:globalThis.proof,file:await(await import('node:fs/promises')).readFile('retained.txt','utf8')});",
        bridge,
        signal(),
    );
    expect(restored.output).toContain("42");
    expect(restored.output).toContain("worker-restart");
    await expect(client.get({ ...identity, owner: "instance-b/provider-installation-a" }, signal())).rejects.toThrow(
        "NOT_FOUND",
    );
    await expect(client.get({ ...identity, owner: "instance-a/provider-installation-b" }, signal())).rejects.toThrow(
        "NOT_FOUND",
    );
    const second = { ...identity, id: crypto.randomUUID() };
    await expect(client.create(second, signal())).rejects.toThrow("QUOTA_EXCEEDED");
    await client.suspend(identity, 2, signal());
    await client.create(second, signal());
    await expect(client.create({ ...identity, id: crypto.randomUUID() }, signal())).rejects.toThrow("QUOTA_EXCEEDED");
    expect((await client.list(identity.owner, null, 50, signal())).items).toHaveLength(2);
    await client.remove(second, 1, (await client.get(second, signal())).revision, signal());
    await client.remove(identity, 2, (await client.get(identity, signal())).revision, signal());
    await f.stop();
    await Bun.write(
        join(f.directory, "result.json"),
        JSON.stringify(
            {
                passed: true,
                subprocess: true,
                bridge: true,
                fullProcessRestart: true,
                variableAndFileRestored: true,
                crossInstanceRefused: true,
                crossInstallationRefused: true,
                maximumActive: 1,
                maximumRetained: 2,
                first,
                restored,
            },
            null,
            2,
        ),
    );
    console.log(JSON.stringify({ passed: true, directory: f.directory, restored }));
} finally {
    await f.cleanup();
    await tls?.cleanup();
}
