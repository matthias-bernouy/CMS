import { mkdir, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import { startFixture, docker } from "../runner/docker";
import { prepareEnvironment } from "../runner/sandbox/setup";
process.umask(0o077);
const output = resolve(Bun.argv[2]!);
const packages = Bun.argv.slice(3).map((path) => resolve(path));
await mkdir(output, { recursive: true, mode: 0o700 });
const fixture = await startFixture(join(output, "fixture"));
const results = [];
try {
    for (const [index, sdkPackage] of packages.entries()) {
        const connection = await fixture.control({ command: "prepare", name: "read", label: `metadata-${index}` });
        const directory = join(output, `package-${index}`);
        await mkdir(directory, { mode: 0o700 });
        const environment = await prepareEnvironment(fixture, directory, "sdk", connection, {
            model: "unused",
            reasoning: "medium",
            sdkPackage,
        });
        try {
            const cache = environment.runtimePackage!.version.endsWith(".6");
            const script = `import {connect} from '@cyaxis/ulvia-sdk/node'; const client=await connect({schemaCache:${cache}}); await client.call('ulvia/cms.content','pages.get',{id:${JSON.stringify(connection.pages[0].id)}}); await client.call('ulvia/cms.content','pages.list',{limit:1}); await client.call('ulvia/cms.content','site.get',{}); console.log(JSON.stringify({ok:true}));`;
            const start = performance.now();
            for (let process = 0; process < 3; process++) {
                const stdout = await docker([
                    "exec",
                    environment.worker,
                    "/usr/local/bin/node",
                    "--input-type=module",
                    "-e",
                    script,
                ]);
                if (!JSON.parse(stdout).ok) {
                    throw new Error("Installed Node SDK mechanical failure");
                }
            }
            const durationMs = performance.now() - start;
            const inspected = await fixture.control({ command: "inspect" });
            const native = inspected.traces.filter((t: { layer: string }) => t.layer === "gateway");
            results.push({
                runtimePackage: environment.runtimePackage,
                schemaCache: cache,
                processes: 3,
                durationMs,
                requests: native.length,
                descriptions: native.filter((t: { path: string }) => t.path.endsWith("/capabilities")).length,
                catalogues: native.filter((t: { path: string }) => t.path.endsWith("/contracts")).length,
            });
            if (!environment.runtimePackage!.version.endsWith(".3")) {
                const check =
                    "import {connect} from '@cyaxis/ulvia-sdk/node'; const client=await connect(); const result=await client.search('pages.get',{includeInput:true}); if(!result.items.some(item=>item.id==='pages.get'&&item.input?.required.includes('id')))throw new Error('Missing native input signature'); console.log(JSON.stringify({signature:true}));";
                const signature = JSON.parse(
                    await docker([
                        "exec",
                        environment.worker,
                        "/usr/local/bin/node",
                        "--input-type=module",
                        "-e",
                        check,
                    ]),
                );
                if (!signature.signature) {
                    throw new Error("Native combined search failed");
                }
                Object.assign(results.at(-1)!, { nativeSignatureCheck: true });
                if (environment.runtimePackage!.version.endsWith(".8")) {
                    const fields =
                        "import {connect} from '@cyaxis/ulvia-sdk/node'; const client=await connect(); const result=await client.search('list workspace files',{includeInput:true}); const match=result.items.find(item=>item.id==='workspace.get'); if(!match?.outputShape?.properties?.items?.items?.properties?.visibility?.enum?.includes('public'))throw new Error('Missing native result field/enum'); console.log(JSON.stringify({shape:true}));";
                    const shape = JSON.parse(
                        await docker([
                            "exec",
                            environment.worker,
                            "/usr/local/bin/node",
                            "--input-type=module",
                            "-e",
                            fields,
                        ]),
                    );
                    if (!shape.shape) {
                        throw new Error("Native output shape failed");
                    }
                    Object.assign(results.at(-1)!, { nativeOutputShapeCheck: true });
                }
            }
            await writeFile(join(output, "results.json"), JSON.stringify(results, null, 2));
            console.log(JSON.stringify(results.at(-1)));
        } finally {
            await environment.cleanup();
            await fixture.control({ command: "clear" });
        }
    }
} finally {
    await fixture.close();
}
