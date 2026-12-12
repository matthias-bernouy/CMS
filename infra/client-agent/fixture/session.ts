import { resolve } from "node:path";
import { admitContractRelease } from "@bernouy/ulvia-sources/language";
import { UlviaClient } from "@bernouy/ulvia-client";
import { documentationProcesses } from "../../../tests/integration/instance/documentation/native";
import { repositoryApi } from "../../../tests/integration/instance/repository/client";

export async function createSession() {
    const fixture = await documentationProcesses();
    const api = repositoryApi(fixture.cmsUrl);
    const administrator = await api.session(fixture.administrator.email, fixture.administrator.password);
    const pat = await api.pat(administrator.cookie);
    const client = new UlviaClient({ origin: fixture.cmsUrl, token: () => pat.token, timeoutMs: 60_000 });
    const bootstrap = resolve(import.meta.dir, "../../../packages/runtimes/ulvia-cli/dist/bootstrap");
    const index = await Bun.file(resolve(bootstrap, "index.json")).json();
    const available = await Promise.all(
        (index.contracts as string[]).map(async (path) =>
            admitContractRelease(await Bun.file(resolve(bootstrap, path)).json()),
        ),
    );
    const selected = [];
    let cursor: string | undefined;
    do {
        const page = await client.contracts({ limit: 50, cursor });
        selected.push(...page.items);
        cursor = page.nextCursor ?? undefined;
    } while (cursor);
    const contracts = selected.map((pin) => {
        const contract = available.find(
            (item) => item.release.contractId === pin.contractId && item.digest === pin.releaseDigest,
        );
        if (!contract) {
            throw new Error(`Missing exact benchmark contract: ${pin.contractId}@${pin.version}`);
        }
        return contract;
    });
    return { fixture, api, administrator, pat, client, contracts };
}
export type Session = Awaited<ReturnType<typeof createSession>>;
