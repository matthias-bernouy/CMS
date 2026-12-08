import { expect } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";

/** Execute the installed Node package against the disposable CMS, not workspace imports. */
export async function connectInstalledSdkWithPassword(
    consumer: string,
    origin: string,
    administrator: { email: string; password: string },
) {
    const config = await mkdtemp(join(tmpdir(), "ulvia-installed-form-"));
    try {
        const child = Bun.spawn(["node", "--input-type=module"], {
            cwd: consumer,
            env: {
                ...process.env,
                ULVIA_TEST_ORIGIN: origin,
                ULVIA_TEST_EMAIL: administrator.email,
                ULVIA_TEST_PASSWORD: administrator.password,
                ULVIA_CLIENT_CONFIG_DIR: config,
            },
            stdin: "pipe",
            stdout: "pipe",
            stderr: "pipe",
        });
        child.stdin.write(`
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { connectForm, connect } from '@cyaxis/ulvia-sdk/node';
const form = await connectForm({
    origin: process.env.ULVIA_TEST_ORIGIN,
    configDirectory: process.env.ULVIA_CLIENT_CONFIG_DIR,
    openBrowser: async url => {
        const local = new URL(url);
        const page = await fetch(url);
        assert((await page.text()).includes('Sign in and connect'));
        const response = await fetch(url, {method: 'POST', headers: {Origin: local.origin},
            body: new URLSearchParams({session: local.pathname.slice(1), mode: 'password',
                email: process.env.ULVIA_TEST_EMAIL, password: process.env.ULVIA_TEST_PASSWORD})});
        assert.equal(response.status, 200);
        assert((await response.text()).includes("You're all set"));
        return true;
    }
});
try {
    assert.equal((await form.completion).connected, true);
    const saved = await readFile(join(form.configDirectory, 'connection.json'), 'utf8');
    assert(!saved.includes(process.env.ULVIA_TEST_PASSWORD));
    const client = await connect({configDirectory: form.configDirectory});
    const pats = await client.call('ulvia/cms.access', 'list-personal-access-tokens', {});
    const issued = pats.tokens.filter(item => item.name === 'Ulvia assistant');
    assert.equal(issued.length, 1);
    assert(Date.parse(issued[0].expiresAt) > Date.now() + 29 * 24 * 3600000);
    assert.equal((await client.call('ulvia/cms.access', 'revoke-personal-access-token', {id: issued[0].id})).revoked, true);
    await assert.rejects(client.contracts());
    console.log(JSON.stringify({sdkOwnedForm: true, passwordConnected: true, revoked: true}));
} finally { form.close(); }
`);
        child.stdin.end();
        const [exit, stdout, stderr] = await Promise.all([
            child.exited,
            new Response(child.stdout).text(),
            new Response(child.stderr).text(),
        ]);
        expect({ exit, stderr }).toEqual({ exit: 0, stderr: "" });
        expect(stdout).not.toContain(administrator.password);
        expect(JSON.parse(stdout)).toEqual({ sdkOwnedForm: true, passwordConnected: true, revoked: true });
    } finally {
        await rm(config, { recursive: true, force: true });
    }
}
