import historical from "./retained.json";
import cutover from "./archived/pre-http-cutover.json";
import type { ContractRelease } from "@bernouy/ulvia-sources/language";

/** Historical bytes remain immutable; withdrawn protocols never grant executable support. */
const unchangedHttp = new Set([
    "sha256:55ad112d89e38915ccb21fc6cc7ebe65d43d670c76da79be6d465f79758e0ce5",
    "sha256:358b2e7e889f656320dd824a698c425a500211ea80695d120e5f4effe1255c08",
    "sha256:0cfc85a809d4078e5e95adc94d023d65fa6d626074093f1a880090ce02b8f9f2",
    "sha256:0e312b93bdd939df59e4b837aba02be5f0b750485cf88db41fcec0411cdd9437",
]);
export const supportedRetained = [...historical, ...cutover.filter(({ digest }) => unchangedHttp.has(digest))].filter(
    ({ canonicalJson }) => {
        const release = JSON.parse(canonicalJson) as ContractRelease;
        return !release.capabilities.some(
            (capability) =>
                capability.id.includes("mcp") || capability.bindings.some((binding) => binding.transport === "mcp"),
        );
    },
);
