import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve, join } from "node:path";
import { documentationProcesses } from "../instance/documentation/native";
import { repositoryApi } from "../instance/repository/client";
import { connectInstalledSdkWithPassword } from "./login";

test.skipIf(process.env.ULVIA_RUN_CLIENT_NATIVE !== "1")(
    "installed Node SDK creates, reads and deletes a page on native Edge/Provider/Mongo with PAT and no MCP",
    async () => {
        const fixture = await documentationProcesses();
        const config = await mkdtemp(join(tmpdir(), "ulvia-node-cli-"));
        try {
            const api = repositoryApi(fixture.cmsUrl);
            const session = await api.session(fixture.administrator.email, fixture.administrator.password);
            const pat = await api.pat(session.cookie);
            for (const path of ["/.cms/mcp", "/.cms/oauth/authorize", "/.well-known/oauth-authorization-server"]) {
                const response = await fetch(fixture.cmsUrl + path, { redirect: "manual" });
                expect(response.status).toBe(404);
                await response.body?.cancel();
            }
            const consumer = resolve(import.meta.dir, "../../../artifacts/client-sdk/consumer");
            const cli = resolve(consumer, "node_modules/@cyaxis/ulvia-sdk/dist/cli.js");
            const command = async (args: string[], input = "") => {
                const process = Bun.spawn(["node", cli, ...args], {
                    cwd: consumer,
                    env: { ...globalThis.process.env, ULVIA_CLIENT_CONFIG_DIR: config },
                    stdin: "pipe",
                    stdout: "pipe",
                    stderr: "pipe",
                });
                process.stdin.write(input);
                process.stdin.end();
                const [exit, stdout, stderr] = await Promise.all([
                    process.exited,
                    new Response(process.stdout).text(),
                    new Response(process.stderr).text(),
                ]);
                expect({ exit, stderr }).toEqual({ exit: 0, stderr: "" });
                expect(stdout).not.toContain(pat.token);
                return stdout;
            };
            expect(JSON.parse(await command(["connect", fixture.cmsUrl, "--token-stdin"], pat.token)).connected).toBe(
                true,
            );
            expect(JSON.parse(await command(["status"])).connected).toBe(true);
            expect(JSON.parse(await command(["capabilities", "describe", "ulvia/cms.content", "pages.get"])).id).toBe(
                "pages.get",
            );
            expect(await command(["skill"])).toContain("# Work with Ulvia");
            await command(["disconnect"]);
            await connectInstalledSdkWithPassword(consumer, fixture.cmsUrl, fixture.administrator);
            const child = Bun.spawn(["node", "--input-type=module"], {
                cwd: consumer,
                env: { ...process.env, ULVIA_TEST_ORIGIN: fixture.cmsUrl, ULVIA_TEST_PAT: pat.token },
                stdin: "pipe",
                stdout: "pipe",
                stderr: "pipe",
            });
            child.stdin.write(`
            import assert from 'node:assert/strict';
            import { UlviaClient } from '@cyaxis/ulvia-sdk';
            const client = new UlviaClient({ origin: process.env.ULVIA_TEST_ORIGIN, token: () => process.env.ULVIA_TEST_PAT });
            const contracts = await client.contracts();
            assert(contracts.items.some(item => item.contractId === 'ulvia/cms.content'));
            const description = await client.describe('ulvia/cms.content', 'pages.get');
            assert(description.definitionJson);
            const bytes = Buffer.from('Private native SDK upload — verified');
            const upload = await client.call('ulvia/cms.files', 'workspace.upload.create', {
                filename: 'sdk-upload.txt', size: bytes.length, contentType: 'text/plain', visibility: 'private'
            });
            assert(upload.uploadUrl.startsWith(process.env.ULVIA_TEST_ORIGIN + '/.cms/call/ulvia/cms.files/uploads/'));
            const before = await client.call('ulvia/cms.files', 'workspace.get');
            const denied = await fetch(upload.uploadUrl, {method: 'PUT', headers: {
                Authorization: 'Bearer ' + process.env.ULVIA_TEST_PAT, 'Upload-Token': 'invalid-upload-token'
            }, body: bytes});
            assert([401,403,404].includes(denied.status));
            await denied.body?.cancel();
            assert.deepEqual(await client.call('ulvia/cms.files', 'workspace.get'), before);
            const written = await fetch(upload.uploadUrl, {method: 'PUT', headers: {
                Authorization: 'Bearer ' + process.env.ULVIA_TEST_PAT, 'Upload-Token': upload.uploadToken
            }, body: bytes});
            assert.equal(written.status, 204);
            await written.body?.cancel();
            await client.call('ulvia/cms.files', 'workspace.upload.complete', {uploadId: upload.uploadId});
            const workspace = await client.call('ulvia/cms.files', 'workspace.get');
            const file = workspace.items.find(item => item.name === 'sdk-upload.txt');
            assert(file);
            const signed = await client.call('ulvia/cms.files', 'workspace.files.sign', {
                fileId: file.fileId, generation: file.generation, expiresIn: 60
            });
            const download = await fetch(signed.url);
            assert.equal(download.status, 200);
            assert.deepEqual(Buffer.from(await download.arrayBuffer()), bytes);
            const page = await client.call('ulvia/cms.content', 'pages.create', {path: '/sdk-native-check', title: 'SDK native check', content: ''});
            const read = await client.invoke(description, { id: page.id });
            assert.equal(read.title, 'SDK native check');
            assert.equal(read.revision, page.revision);
            if (description.docs.length) {
                const guide = await client.readDocumentation({reference: description.docs[0]});
                assert(guide.content.length > 0);
                const search = await client.searchDocumentation({query: "pages.get", contractId: "ulvia/cms.content"});
                assert(search.results.length > 0);
            }
            const deleted = await client.call('ulvia/cms.content', 'pages.delete', { id: page.id, expectedRevision: read.revision });
            assert.equal(deleted.deleted, true);
            await assert.rejects(client.invoke(description, {id: page.id}));
            console.log(JSON.stringify({createdReadDeleted: true, contractsOnFirstPage: contracts.items.length, guideRead: description.docs.length > 0}));
        `);
            child.stdin.end();
            const [exit, stdout, stderr] = await Promise.all([
                child.exited,
                new Response(child.stdout).text(),
                new Response(child.stderr).text(),
            ]);
            expect({ exit, stderr }).toEqual({ exit: 0, stderr: "" });
            expect(JSON.parse(stdout)).toMatchObject({ createdReadDeleted: true, guideRead: true });
            const revoked = await api.request(
                "ulvia/cms.access",
                `/personal-access-tokens/${pat.id}`,
                "DELETE",
                undefined,
                session,
            );
            expect(revoked.ok).toBe(true);
            await revoked.body?.cancel();
        } catch (error) {
            throw new Error(`${String(error)}\n${await fixture.diagnostics()}`);
        } finally {
            await fixture.close();
            await rm(config, { recursive: true, force: true });
        }
    },
    300_000,
);
