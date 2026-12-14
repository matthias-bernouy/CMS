import { command } from "./process";
import { randomUUID } from "node:crypto";
import { testArguments } from "./test-arguments";
import { browserBuildStep, candidateEnvironment, candidateImageStep } from "./images/candidate";

export type WorkspaceStep = { args: string[]; env?: Record<string, string | undefined>; continueOnFailure?: boolean };
const bootstrap = { args: ["bun", "run", "infra/bootstrap.ts"] };
const browser = browserBuildStep;
const tests = ["./quality", "./tests", "./packages"];

/** Each public command owns preparation once; nested stages consume its outputs. */
export function workspaceSteps(action: string | undefined, args: string[]): WorkspaceStep[] {
    if (action === "ulvia") {
        return [bootstrap, browser, { args: ["bun", "run", "packages/runtimes/ulvia-cli/src/index.ts", ...args] }];
    }
    if (action === "check") {
        return [bootstrap, { args: ["bun", "run", "quality/ci/check-all/index.ts", ...args] }];
    }
    if (action === "test") {
        return [bootstrap, browser, { args: ["bun", "test", ...testArguments(args)] }];
    }
    if (action === "perf") {
        return [bootstrap, { args: ["bun", "run", "tests/performance/command/run.ts", ...args] }];
    }
    if (action !== "verify" || args.length) {
        throw new Error("Usage: bun run <check | test | perf | ulvia> [arguments], or bun run verify");
    }
    // Candidate tags belong to this invocation, including concurrent worktrees.
    const candidateVersion = `0.1.0-verify-${randomUUID()}`;
    const candidateImages = candidateEnvironment(candidateVersion);
    return [
        bootstrap,
        { args: ["bun", "run", "quality/ci/check-all/index.ts"] },
        browser,
        {
            args: ["bun", "test", "--timeout=30000", ...tests],
            env: { ULVIA_RUN_FORMS_MONGO: "0", ULVIA_RUN_FORMS_JOURNEY: "0" },
            continueOnFailure: true,
        },
        {
            args: ["bun", "test", "./tests/operations/distribution/images/native/publication.native.test.ts"],
            env: { ULVIA_RUN_IMAGE_PUBLICATION: "1" },
            continueOnFailure: true,
        },
        {
            args: ["bun", "test", "./tests/integration/collections/animations.browser.test.ts"],
            env: { ULVIA_RUN_COLLECTION_STYLE_BROWSER: "1" },
            continueOnFailure: true,
        },
        {
            args: [
                "bun",
                "test",
                "packages/foundation/browser-capture/tests/capture.browser.test.ts",
                "tests/integration/agents/studio.browser.test.ts",
                "packages/foundation/browser-capture/tests/sandbox.browser.test.ts",
                "packages/surfaces/ulvia-provider/tests/capabilities/content/captures/journey.browser.test.ts",
                "packages/runtimes/ulvia-cli/tests/preview/capture.browser.test.ts",
                "packages/runtimes/ulvia-cli/tests/preview/installed/documents.browser.test.ts",
                "packages/runtimes/ulvia-cli/tests/preview/bundled.browser.test.ts",
                "packages/runtimes/ulvia-cli/tests/preview/native-worker.browser.test.ts",
            ],
            env: {
                ULVIA_RUN_CAPTURE_BROWSER: "1",
                ULVIA_RUN_EXAMPLE_BROWSER: "1",
                ULVIA_RUN_AGENT_STUDIO_BROWSER: "1",
            },
            continueOnFailure: true,
        },
        {
            args: [
                "bun",
                "test",
                "./tests/integration/content",
                "./tests/integration/observability",
                "./tests/integration/email-templates",
                "./tests/integration/sandbox/quotas.mongo.test.ts",
            ],
            env: {
                ULVIA_RUN_CONTENT_LIFECYCLE: "1",
                ULVIA_RUN_SANDBOX_MONGO: "1",
                ULVIA_RUN_CLUSTER_LOGS_MONGO: "1",
                ULVIA_RUN_EMAIL_TEMPLATES_MONGO: "1",
            },
            continueOnFailure: true,
        },
        {
            args: [
                "bun",
                "test",
                "--timeout=30000",
                "packages/features/auth/tests/accounts/events/mongo.test.ts",
                "packages/features/forms/tests/mongo.test.ts",
                "packages/features/forms/tests/mongo-lists.test.ts",
                "packages/features/forms/tests/events/initiator.mongo.test.ts",
                "packages/features/forms/tests/migration/mongo.test.ts",
                "packages/runtimes/ulvia-provider-server/tests/provider-contracts/native/bootstrap/migrations/forms.mongo.test.ts",
                "packages/runtimes/ulvia-provider-server/tests/provider-contracts/native/bootstrap/migrations/sources/migration.mongo.test.ts",
                "packages/runtimes/ulvia-provider-server/tests/hosting/bootstrap/sources.mongo.test.ts",
                "packages/runtimes/ulvia-provider-server/tests/provider-contracts/native/bootstrap/migrations/system/system.mongo.test.ts",
                "packages/runtimes/ulvia-provider-server/tests/provider-contracts/native/bootstrap/migrations/system/collections.mongo.test.ts",
                "packages/features/events/tests",
                "packages/features/repository/tests/providers/sources/storage/mongo.test.ts",
                "tests/integration/gateway",
                "packages/features/workflows/tests/mongo.test.ts",
                "packages/features/workflows/tests/resources/mongo-installations.test.ts",
            ],
            env: {
                ULVIA_RUN_ACCESS_EVENTS_MONGO: "1",
                ULVIA_RUN_FORMS_MONGO: "1",
                ULVIA_RUN_FORMS_MIGRATION_MONGO: "1",
                ULVIA_RUN_SOURCES_MIGRATION_MONGO: "1",
                ULVIA_RUN_EVENTS_MONGO: "1",
                ULVIA_RUN_WORKFLOWS_MONGO: "1",
            },
            continueOnFailure: true,
        },
        {
            args: [
                "bun",
                "test",
                "packages/runtimes/ulvia-provider-server/tests/composition/execution/host.docker.test.ts",
            ],
            env: { ULVIA_RUN_EXECUTION_HOST: "1" },
            continueOnFailure: true,
        },
        { args: ["bun", "x", "tsc", "--project", "tests/performance/tsconfig.json"] },
        { args: ["bun", "run", "tests/performance/command/check.ts"] },
        { args: ["bun", "run", "tests/performance/compatibility/run.ts"], continueOnFailure: true },
        {
            args: ["bun", "test", "packages/runtimes/ulvia-cli/tests/stack/maintenance/presentation"],
            env: { ULVIA_RUN_MAINTENANCE_FRONTEND: "1" },
            continueOnFailure: true,
        },
        candidateImageStep(candidateVersion),
        {
            args: ["bun", "test", "tests/integration/monitoring/journey.docker.test.ts"],
            env: { ...candidateImages, ULVIA_RUN_CONTROL_MONITORING: "1" },
            continueOnFailure: true,
        },
        { args: ["bun", "run", "packages/runtimes/ulvia-cli/tests/stack/maintenance/upgrade/historical.ts"] },
        {
            args: [
                "bun",
                "test",
                "packages/runtimes/ulvia-cli/tests/stack/maintenance/upgrade/journey.test.ts",
                "packages/runtimes/ulvia-cli/tests/stack/maintenance/upgrade/system.journey.test.ts",
            ],
            env: { ...candidateImages, ULVIA_RUN_UPGRADE_CRASH_JOURNEY: "1" },
            continueOnFailure: true,
        },
        {
            args: ["bun", "test", "tests/integration/instance/accounts/journey.test.ts"],
            env: { ...candidateImages, ULVIA_RUN_ACCESS_EVENTS_JOURNEY: "1" },
            continueOnFailure: true,
        },
        {
            args: ["bun", "test", "tests/integration/instance/forms/journey.test.ts"],
            env: { ...candidateImages, ULVIA_RUN_FORMS_JOURNEY: "1" },
            continueOnFailure: true,
        },
        {
            args: [
                "bun",
                "test",
                "tests/integration/instance/publication/journey.docker.test.ts",
                "tests/integration/instance/publication/availability.docker.test.ts",
            ],
            env: {
                ...candidateImages,
                ULVIA_RUN_PUBLICATION_DIAGNOSTICS: "1",
                ULVIA_RUN_PUBLICATION_AVAILABILITY: "1",
            },
            continueOnFailure: true,
        },
        {
            args: ["bun", "test", "packages/runtimes/ulvia-cli/tests/stack/edge-smoke.browser.test.ts"],
            env: { ...candidateImages, ULVIA_RUN_EDGE_SMOKE: "1" },
            continueOnFailure: true,
        },
        {
            args: ["bun", "run", "packages/runtimes/ulvia-provider-server/tests/hosting/tls/run.ts"],
            env: candidateImages,
        },
    ].map((step) => {
        if (step.args[0] !== "bun" || step.args[1] !== "test") {
            return step;
        }
        return {
            ...step,
            args: step.args.map((argument, index) =>
                index > 1 && /^(packages|tests)\//u.test(argument) ? `./${argument}` : argument,
            ),
        };
    });
}

/** Diagnostic stage failures remain fatal overall, but must not hide later acceptance evidence. */
export async function executeWorkspace(steps: readonly WorkspaceStep[], execute = command): Promise<void> {
    const failures: string[] = [];
    for (const step of steps) {
        try {
            await execute(step.args, { env: step.env });
        } catch (error) {
            if (!step.continueOnFailure) {
                throw error;
            }
            failures.push(step.args.join(" "));
        }
    }
    if (failures.length) {
        throw new Error(`Verification failed in ${failures.length} diagnostic stages:\n${failures.join("\n")}`);
    }
}

if (import.meta.main) {
    const [action, ...args] = Bun.argv.slice(2);
    await executeWorkspace(workspaceSteps(action, args));
}
