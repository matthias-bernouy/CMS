import { expect, test } from "bun:test";
import { executeWorkspace, workspaceSteps } from "../../infra/workspace";

test("focused test arguments are forwarded and verify rejects partial selection", () => {
    const args = ["./packages/features/auth/tests", "--test-name-pattern", "authorization"];
    expect(workspaceSteps("test", args).at(-1)?.args).toEqual(["bun", "test", ...args]);
    expect(() => workspaceSteps("verify", ["--only", "tests"])).toThrow("Usage:");
});

test("verify retains functional acceptance and static performance guards without measured campaigns", () => {
    const steps = workspaceSteps("verify", []);
    expect(steps.filter(({ args }) => args.includes("infra/bootstrap.ts"))).toHaveLength(1);
    expect(steps.filter(({ args }) => args.includes("build:browser"))).toHaveLength(1);
    expect(steps.find(({ env }) => env?.ULVIA_RUN_IMAGE_PUBLICATION === "1")).toMatchObject({
        args: ["bun", "test", "./tests/operations/distribution/images/native/publication.native.test.ts"],
        continueOnFailure: true,
    });
    expect(steps.find(({ env }) => env?.ULVIA_RUN_EDGE_SMOKE === "1")?.args).toContain(
        "./packages/runtimes/ulvia-cli/tests/stack/edge-smoke.browser.test.ts",
    );
    expect(steps.find(({ env }) => env?.ULVIA_RUN_COLLECTION_STYLE_BROWSER === "1")).toMatchObject({
        args: ["bun", "test", "./tests/integration/collections/animations.browser.test.ts"],
        continueOnFailure: true,
    });
    expect(workspaceSteps("test", []).some(({ env }) => env?.ULVIA_RUN_COLLECTION_STYLE_BROWSER === "1")).toBe(false);
    expect(steps.find(({ env }) => env?.ULVIA_RUN_AGENT_STUDIO_BROWSER === "1")?.args).toContain(
        "./tests/integration/agents/studio.browser.test.ts",
    );
    expect(
        workspaceSteps("test", []).some(
            ({ env }) => env?.ULVIA_RUN_SANDBOX_MONGO === "1" || env?.ULVIA_RUN_AGENT_STUDIO_BROWSER === "1",
        ),
    ).toBe(false);

    expect(steps.find(({ env }) => env?.ULVIA_RUN_CONTENT_LIFECYCLE === "1")).toMatchObject({
        args: [
            "bun",
            "test",
            "./tests/integration/content",
            "./tests/integration/observability",
            "./tests/integration/email-templates",
            "./tests/integration/sandbox/quotas.mongo.test.ts",
        ],
        env: { ULVIA_RUN_CLUSTER_LOGS_MONGO: "1", ULVIA_RUN_EMAIL_TEMPLATES_MONGO: "1", ULVIA_RUN_SANDBOX_MONGO: "1" },
        continueOnFailure: true,
    });
    expect(steps.find(({ env }) => env?.ULVIA_RUN_FORMS_MONGO === "1")?.args).toContain(
        "./packages/features/forms/tests/mongo.test.ts",
    );
    expect(steps.find(({ env }) => env?.ULVIA_RUN_SOURCES_MIGRATION_MONGO === "1")?.args).toContain(
        "./packages/runtimes/ulvia-provider-server/tests/provider-contracts/native/bootstrap/migrations/sources/migration.mongo.test.ts",
    );
    expect(steps.find(({ env }) => env?.ULVIA_RUN_SOURCES_MIGRATION_MONGO === "1")?.args).toContain(
        "./tests/integration/gateway",
    );
    expect(steps.find(({ env }) => env?.ULVIA_RUN_FORMS_JOURNEY === "1")?.args).toContain(
        "./tests/integration/instance/forms/journey.test.ts",
    );
    expect(steps.find(({ env }) => env?.ULVIA_RUN_ACCESS_EVENTS_MONGO === "1")?.args).toContain(
        "./packages/features/auth/tests/accounts/events/mongo.test.ts",
    );
    expect(steps.find(({ env }) => env?.ULVIA_RUN_ACCESS_EVENTS_JOURNEY === "1")?.args).toContain(
        "./tests/integration/instance/accounts/journey.test.ts",
    );
    expect(steps.find(({ env }) => env?.ULVIA_RUN_PUBLICATION_AVAILABILITY === "1")?.args).toContain(
        "./tests/integration/instance/publication/availability.docker.test.ts",
    );
    expect(steps.filter(({ args }) => args.includes("infra/images/build.ts"))).toHaveLength(1);
    const version = steps.find(({ args }) => args.includes("infra/images/build.ts"))!.args.at(-1)!;
    expect(version).toMatch(/^0\.1\.0-verify-[a-f0-9-]{36}$/u);
    expect(steps.at(-1)?.env?.ULVIA_TLS_TEST_IMAGE).toBe(`docker.io/cyaxis/ulvia-provider:${version}`);
    expect(workspaceSteps("verify", []).at(-1)?.env?.ULVIA_TLS_TEST_IMAGE).not.toBe(
        steps.at(-1)?.env?.ULVIA_TLS_TEST_IMAGE,
    );
    expect(steps.some(({ args }) => args.includes("tests/performance/command/check.ts"))).toBe(true);
    expect(steps.filter(({ args }) => args.includes("tests/performance/compatibility/run.ts"))).toHaveLength(1);
    for (const removed of [
        "tests/performance/assessment/run.ts",
        "tests/performance/delivery/run.ts",
        "tests/performance/benchmarks/run.ts",
        "tests/performance/benchmarks/collections/repository/run.ts",
    ]) {
        expect(steps.some(({ args }) => args.includes(removed))).toBe(false);
    }
});

test("verify uses explicit filesystem paths instead of matching archived worktree test names", () => {
    const steps = workspaceSteps("verify", []).filter(({ args }) => args[0] === "bun" && args[1] === "test");
    expect(steps.length).toBeGreaterThan(0);
    for (const step of steps) {
        const argumentsAfterCommand = step.args.slice(2);
        const paths = argumentsAfterCommand.filter((argument) => !argument.startsWith("--"));
        expect(paths.length).toBeGreaterThan(0);
        expect(paths.every((path) => path.startsWith("./"))).toBe(true);
        expect(argumentsAfterCommand.filter((argument) => argument.startsWith("--"))).toEqual(
            argumentsAfterCommand.includes("--timeout=30000") ? ["--timeout=30000"] : [],
        );
    }
});

test("perf forwards exact selections and listing to preflight without unconditional image builds", () => {
    const args = ["--scenario", "example", "--list"];
    const steps = workspaceSteps("perf", args);
    expect(steps).toHaveLength(2);
    expect(steps[0]?.args).toContain("infra/bootstrap.ts");
    expect(steps[1]?.args).toEqual(["bun", "run", "tests/performance/command/run.ts", ...args]);
});

test("performance failures still allow later journeys while failed prerequisites stop dependent stages", async () => {
    const visited: string[] = [];
    const execute = async (args: readonly string[]) => {
        visited.push(args[0]!);
        if (args[0] === "performance") {
            throw new Error("Budget failure");
        }
        return "";
    };
    await expect(
        executeWorkspace([{ args: ["performance"], continueOnFailure: true }, { args: ["tls"] }], execute),
    ).rejects.toThrow("diagnostic stages");
    expect(visited).toEqual(["performance", "tls"]);
    visited.length = 0;
    await expect(executeWorkspace([{ args: ["performance"] }, { args: ["dependent"] }], execute)).rejects.toThrow(
        "Budget failure",
    );
    expect(visited).toEqual(["performance"]);
});

test("test options alone retain maintained discovery while option values are not mistaken for paths", () => {
    const options = [
        "--test-name-pattern",
        "authorization",
        "--timeout",
        "1000",
        "--coverage-dir",
        "artifacts/coverage",
    ];
    expect(workspaceSteps("test", options).at(-1)?.args).toEqual([
        "bun",
        "test",
        "./quality",
        "./tests",
        "./packages",
        ...options,
    ]);
    const focused = ["--test-name-pattern", "authorization", "./tests/operations"];
    expect(workspaceSteps("test", focused).at(-1)?.args).toEqual(["bun", "test", ...focused]);
});
