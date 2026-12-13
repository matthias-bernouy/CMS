import { mkdtemp, chmod, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createServer } from "node:net";
import { X509Certificate } from "node:crypto";
export async function certificates() {
    const root = await mkdtemp(join(tmpdir(), "ulvia-worker-tls-"));
    const command = async (args: string[]) => {
        const child = Bun.spawn(["openssl", ...args], { cwd: root, stdout: "ignore", stderr: "ignore" });
        if (await child.exited) {
            throw new Error("Worker TLS fixture certificate generation failed");
        }
    };
    await command([
        "req",
        "-x509",
        "-newkey",
        "rsa:2048",
        "-nodes",
        "-sha256",
        "-days",
        "2",
        "-subj",
        "/CN=workspace-test-ca",
        "-keyout",
        "ca.key",
        "-out",
        "ca.crt",
        "-addext",
        "basicConstraints=critical,CA:TRUE",
    ]);
    for (const [name, usage] of [
        ["server", "serverAuth"],
        ["client", "clientAuth"],
        ["unenrolled", "clientAuth"],
    ]) {
        await command([
            "req",
            "-newkey",
            "rsa:2048",
            "-nodes",
            "-sha256",
            "-subj",
            `/CN=${name}`,
            "-keyout",
            `${name}.key`,
            "-out",
            `${name}.csr`,
        ]);
        await Bun.write(
            join(root, `${name}.ext`),
            `extendedKeyUsage=${usage}\n${name === "server" ? "subjectAltName=DNS:localhost,IP:127.0.0.1\n" : ""}`,
        );
        await command([
            "x509",
            "-req",
            "-in",
            `${name}.csr`,
            "-CA",
            "ca.crt",
            "-CAkey",
            "ca.key",
            "-CAcreateserial",
            "-days",
            "2",
            "-sha256",
            "-extfile",
            `${name}.ext`,
            "-out",
            `${name}.crt`,
        ]);
        await chmod(join(root, `${name}.crt`), 0o600);
    }
    await chmod(join(root, "ca.crt"), 0o600);
    const server = createServer();
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    if (!address || typeof address === "string") {
        throw new Error("TLS fixture requires a loopback port");
    }
    const port = address.port;
    await new Promise<void>((resolve) => server.close(() => resolve()));
    const clientFingerprint = new X509Certificate(
        await Bun.file(join(root, "client.crt")).text(),
    ).fingerprint256.replaceAll(":", "");
    return {
        root,
        port,
        clientFingerprint,
        file: (name: string) => join(root, name),
        text: (name: string) => Bun.file(join(root, name)).text(),
        cleanup: () => rm(root, { recursive: true, force: true }),
    };
}
