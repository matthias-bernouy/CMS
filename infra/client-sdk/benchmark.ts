import { resolve } from "node:path";
import { admitContractRelease } from "@bernouy/ulvia-contracts";
import { CapabilityMcpBinding } from "@bernouy/cms-gateway/mcp";
import { CapabilityClientCatalogue } from "@bernouy/cms-gateway/client";

// Adapter-only measurement on this checkout's generated official inventory. No model or billing estimates.
const root = resolve(import.meta.dir, "../..");
const bootstrap = resolve(root, "packages/runtimes/ulvia-cli/dist/bootstrap");
const index = await Bun.file(resolve(bootstrap, "index.json")).json();
const contracts = await Promise.all(
    (index.contracts as string[]).map(async (path) =>
        admitContractRelease(await Bun.file(resolve(bootstrap, path)).json()),
    ),
);
const context = { siteId: "benchmark", actor: { kind: "administrator" as const, subjectId: "owner" } };
const mcp = new CapabilityMcpBinding({
    contracts: async () => contracts,
    invoker: {
        invoke: async () => {
            throw new Error("Discovery must not invoke business capabilities");
        },
    },
});
const catalogue = new CapabilityClientCatalogue({ contracts: async () => contracts });
const bytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).byteLength;
let tools = 0;
let toolBytes = 0;
let pages = 0;
let cursor: string | undefined;
do {
    const page = await mcp.list(context, cursor);
    tools += page.tools.length;
    toolBytes += bytes(page);
    pages++;
    cursor = page.nextCursor;
} while (cursor);
const contractPage = await catalogue.contracts({ limit: 50 }, context);
const search = await catalogue.read({ query: "pages.get" }, context);
const detail = await catalogue.read({ contractId: "ulvia/cms.content", capabilityId: "pages.get" }, context);
const skillBytes = (await Bun.file(resolve(root, "packages/platform/client/SKILL.md")).bytes()).byteLength;
const readmeBytes = (await Bun.file(resolve(root, "packages/platform/client/README.md")).bytes()).byteLength;
const httpCapabilityCount = contracts.reduce(
    (sum, item) =>
        sum +
        item.release.capabilities.filter(
            (cap) =>
                !cap.id.startsWith("gateway.") &&
                !cap.responseEffects?.length &&
                cap.bindings.some((binding) => binding.transport === "http"),
        ).length,
    0,
);
const samples: { mcpListMs: number; targetedMetadataMs: number }[] = [];
for (let run = 0; run < 21; run++) {
    let next: string | undefined;
    const mcpStart = performance.now();
    do {
        next = (await mcp.list(context, next)).nextCursor;
    } while (next);
    const mcpListMs = performance.now() - mcpStart;
    const httpStart = performance.now();
    await catalogue.read({ contractId: "ulvia/cms.content", capabilityId: "pages.get" }, context);
    const targetedMetadataMs = performance.now() - httpStart;
    if (run) {
        samples.push({ mcpListMs, targetedMetadataMs });
    }
}
const median = (values: number[]) => values.sort((a, b) => a - b)[Math.floor(values.length / 2)];
const report = {
    kind: "ulvia-client-adapter-benchmark/v1",
    generatedAt: new Date().toISOString(),
    contracts: contracts.length,
    mcp: { tools, toolPages: pages, allToolDescriptionsJsonBytes: toolBytes },
    code: {
        httpCapabilities: httpCapabilityCount,
        skillBytes,
        readmeBytes,
        contractPageBytes: bytes(contractPage),
        searchBytes: bytes(search),
        targetedDescriptionBytes: bytes(detail),
        bootstrapAndTargetedBytes: skillBytes + readmeBytes + bytes(contractPage) + bytes(search) + bytes(detail),
    },
    localAdapterTiming: {
        samples: samples.length,
        mcpAllPagesMedianMs: median(samples.map((sample) => sample.mcpListMs)),
        targetedMetadataMedianMs: median(samples.map((sample) => sample.targetedMetadataMs)),
    },
    limits: [
        "MCP and HTTP have different exposure policies; counts are reported separately.",
        "A full MCP catalogue is compared with one targeted Code Mode workflow; this is not an end-to-end agent benchmark.",
        "Byte counts are serialized UTF-8 bytes, not model tokens. README and skill loads are included separately.",
        "Adapter timings exclude network, authorization, provider execution, model inference, documentation reads and retries.",
        "The stock MCP adapter could also be fronted by code execution or lazy tool discovery; protocol choice alone does not determine context cost.",
    ],
};
await Bun.write(resolve(root, "artifacts/client-sdk/benchmark.json"), JSON.stringify(report, null, 2) + "\n");
console.log(JSON.stringify(report, null, 2));
