import { meterInference, reconcileReview } from "./agent/state/recovery/review";
import { composeDiagnostics } from "./stores/diagnostics/composition";
import { compactReceipt } from "./accounting/retention/receipts";
import { selectedAgentRoute } from "./agent/state/contracts";
import type { ExecutionMachines } from "./microvm/registry";
import { reconcileAgentUsage, reconcileAgentOperation } from "./agent/state/recovery";
import { executionAccounting } from "./accounting/executions";
import type { ExecutionCapacity } from "./accounting/capacity";
import { ExecutionBudgets } from "./accounting/budgets";
import { budgetSandbox } from "./accounting/computation";
import { inferenceAccounting } from "./accounting/inference";
import { agentEvidenceRetention } from "./accounting/retention/agent";
import { Agents } from "@bernouy/agents";
import { LanguageModels } from "@bernouy/llm";
import { Sandboxes, SandboxWorkspaces } from "@bernouy/sandbox-service";
import { MongoSystemJobs } from "@bernouy/system-jobs/mongo";
import { createSecretResolver } from "@bernouy/secret-store";
import type { ProviderStores } from "../../../stores/providerStores";
import type { createProviderGateway } from "../../../gateway/createProviderGateway";
import type { ExecutionProfile } from "./profile";
import type { ResourceLifetime } from "../../InstanceResourcePool";
import { executionStores } from "./stores/resources";
import { executionAuthority } from "./access/authority";
import { MicrovmJavascript } from "./microvm/javascript";
import { ConfiguredModels } from "./inference/backend";
import { CodexModelFailure } from "./inference/codexResult";
import { agentAuthority } from "./agent/authority";
import { agentGateway } from "./agent/gateway";
import { providerWorkspaceBridge } from "./access/providerBridge";
import { conversationWorkspaceId, conversationWorkspace } from "./agent/state/workspace";
import { agentPorts } from "./agent/engines/ports";
import { piAgentPorts } from "./agent/engines/pi/ports";
import { piSessions } from "./agent/engines/pi/store";
import { reconcilePiInference } from "./agent/engines/recovery";
import { systemCalls } from "./agent/state/calls";
import { composeWorkspacePool } from "./accounting/workspaces/composition";
export async function composeExecution(options: {
    stores: ProviderStores;
    gateway: Awaited<ReturnType<typeof createProviderGateway>>;
    instanceId: string;
    hostId: string;
    epoch: string;
    assertHost(): void;
    providerId: string;
    profile: ExecutionProfile;
    lifetime: ResourceLifetime;
    capacity: ExecutionCapacity;
    machines: ExecutionMachines;
}) {
    const { stores, gateway, instanceId, providerId, profile, lifetime } = options;
    const budgets = new ExecutionBudgets(stores.db, gateway, instanceId, providerId);
    const records = await executionStores(stores.db, stores.fieldCrypto, instanceId, budgets);
    const diagnostics = await composeDiagnostics(
        stores,
        instanceId,
        budgets,
        profile.diagnostics?.enabled,
        profile.diagnostics?.maximumConversationBytes,
    );
    const jobStore = new MongoSystemJobs(stores.db, stores.fieldCrypto, instanceId);
    await jobStore.init();
    const retainEvidence = await agentEvidenceRetention(
        stores.db,
        stores.fieldCrypto,
        instanceId,
        gateway.siteId,
        jobStore,
        budgets,
    );
    const routes = options.machines.attach(instanceId, lifetime, {
        sandbox: () => managedSandbox,
    });
    const bridges = routes.bridges;
    const workspaceExecutions = routes.workspaceExecutions;
    const workspaceRuntime =
        "workspacesFile" in profile
            ? await composeWorkspacePool({
                  file: profile.workspacesFile,
                  db: stores.db,
                  crypto: stores.fieldCrypto,
                  instanceId,
                  budgets,
                  lifetime,
                  async bridge(entry, executionId, signal) {
                      if (await records.workspaceClaims.protected(entry.owner, entry.id)) {
                          const current = workspaceExecutions.get(executionId);
                          if (!current || current.workspaceId !== entry.id) {
                              throw new Error("No current Agent execution bridge for this private workspace");
                          }
                          return current;
                      }
                      const generic = providerWorkspaceBridge({
                          gateway,
                          instanceId,
                          owner: entry.owner,
                          secret: createSecretResolver(stores.contractSecrets.installations),
                      });
                      return {
                          call: (method, args) => generic.call(method, args, signal),
                          signal,
                          uncertain: generic.uncertain,
                      };
                  },
              })
            : null;
    const sandboxBackend = new MicrovmJavascript(
        { ...profile.javascript, hostId: options.hostId, directory: `${profile.javascript.directory}/${instanceId}` },
        async (owner, environment, _executionId, method, args) => {
            const bridge = bridges.get(environment.id);
            const source = await selectedAgentRoute(gateway, instanceId, providerId);
            if (
                !bridge ||
                !source ||
                owner !== JSON.stringify([instanceId, gateway.siteId, source.selection.installationId])
            ) {
                throw new Error("No current capability bridge for this execution owner");
            }
            return bridge(method, args);
        },
    );
    const managedSandbox = budgetSandbox(
        {
            create: (...args) => {
                routes.sandboxStarted(args[0], args[1]);
                return sandboxBackend.create(...args);
            },
            execute: (...args) => sandboxBackend.execute(...args),
            close: (...args) => sandboxBackend.close(...args),
        },
        budgets,
        profile.javascript,
        options.capacity,
    );
    const jobs = {
        store: jobStore,
        maximumSeconds: 120,
        now: Date.now,
        retain: () => lifetime.retain(),
        failure: (job: { id: string; kind: string }, error: unknown, dispatched: boolean) => {
            // Guest errors may contain private content. Only trusted pre-dispatch infrastructure errors enter diagnostics.
            if (!dispatched) {
                stores.logger.error("execution.job.refused", { jobId: job.id, kind: job.kind }, error);
            }
        },
    };
    const sandbox = new Sandboxes(
        executionAuthority(gateway, instanceId, providerId, "ulvia/sandbox", options.assertHost),
        records.sandbox,
        routes.sandbox,
        { ...jobs, ...executionAccounting(budgets, "ephemeral") },
    );
    const workspaces = new SandboxWorkspaces(
        executionAuthority(gateway, instanceId, providerId, "ulvia/sandbox", options.assertHost),
        workspaceRuntime?.pool ?? null,
        { ...jobs, ...executionAccounting(budgets, "workspace"), maximumSeconds: 300 },
    );
    const configuredModels = new ConfiguredModels(
        profile.models,
        createSecretResolver(stores.contractSecrets.llm),
        fetch,
        (details) => stores.logger.error("inference.adapter.failed", details),
    );
    const models = {
        models: () => configuredModels.models(),
        complete: (...args: Parameters<ConfiguredModels["complete"]>) =>
            options.capacity.inference.run(args[1], () => configuredModels.complete(...args)),
    };
    const llm = new LanguageModels(
        executionAuthority(gateway, instanceId, providerId, "ulvia/llm", options.assertHost),
        models,
        {
            ...jobs,
            ...inferenceAccounting(budgets),
            maximumSeconds: profile.maximumInferenceSeconds ?? 600,
            failureCode: (error, dispatched) =>
                dispatched && error instanceof CodexModelFailure
                    ? `INFERENCE_STOPPED_${error.diagnostic.reason.toUpperCase()}`
                    : undefined,
        },
        records.media,
    );
    const authority = agentAuthority(gateway, instanceId, providerId, options.assertHost);
    const piEntries = new Map<string, Set<string>>();
    const pi = profile.piInstances.includes(instanceId)
        ? await piSessions(stores.db, stores.fieldCrypto, instanceId, budgets, {
              capture: async (record, state) => {
                  const capture = diagnostics.bind(record);
                  if (!capture) {
                      return;
                  }
                  const key = JSON.stringify([record.owner, record.conversation.id]);
                  const previous = piEntries.get(key) ?? new Set<string>();
                  for (const entry of state.entries) {
                      if (!previous.has(String((entry as { id?: string }).id))) {
                          await capture?.("pi.entry", entry);
                      }
                  }
                  if (piEntries.size >= 128) {
                      piEntries.clear();
                  }
                  piEntries.set(
                      key,
                      new Set(state.entries.slice(-1024).map((entry) => String((entry as { id?: string }).id))),
                  );
              },
              retire: (owner, id, conversationId) =>
                  compactReceipt(jobStore, budgets, owner, id, `pi:${conversationId}`),
              failed: (conversationId) =>
                  stores.logger.error("agents.pi.receipts.retention.failed", { conversationId }),
          })
        : null;
    const recoveryFailures = new Set<string>();
    const agents = new Agents({
        recoveryFailed: (conversationId, error) => {
            if (!recoveryFailures.has(conversationId)) {
                if (recoveryFailures.size >= 64) {
                    recoveryFailures.clear();
                }
                recoveryFailures.add(conversationId);
                stores.logger.error("agents.conversation.recovery.refused", {
                    conversationId,
                    reason:
                        error instanceof SyntaxError
                            ? "invalid-json"
                            : error instanceof Error && error.name === "ZodError"
                              ? "invalid-state"
                              : "refused",
                });
            }
        },
        workspace: conversationWorkspace({
            gateway,
            available: !!workspaceRuntime,
            secret: createSecretResolver(stores.contractSecrets.installations),
        }),
        store: records.agents,
        history: records.history.api,
        readArchive: records.archiveConversation.read,
        getArchive: records.archiveConversation.get,
        archiveConversation: async (record) => {
            await records.archiveConversation(record);
            await diagnostics.checkpoint(record);
        },
        checkpointed: async (record) => {
            await diagnostics.checkpoint(record);
            await retainEvidence
                .checkpointed(record)
                .catch((error) => stores.logger.error("agents.evidence.retention.failed", {}, error));
        },
        executor: { hostId: options.hostId, epoch: options.epoch },
        authority,
        reconcile: async (record) => {
            if (record.checkpoint?.version === 2 && record.checkpoint.pending?.kind === "review") {
                return reconcileReview(record, jobStore, instanceId, gateway.siteId, pi ? await pi(record) : undefined);
            }
            if (pi && record.checkpoint?.pending?.kind === "model") {
                const retained = await pi(record);
                return reconcilePiInference({
                    record,
                    ...retained,
                    jobs: jobStore,
                    instanceId,
                    siteId: gateway.siteId,
                    meter: meterInference,
                });
            }
            return reconcileAgentOperation(record, jobStore, instanceId, gateway.siteId);
        },
        maximumSeconds: profile.maximumAgentSeconds,
        limits: {
            maxSteps: 32,
            maxTokens: 800000,
            maxContextChars: 96000,
            maxCodeChars: 8192,
            maxOutputChars: 60000,
            maxResponseChars: 12000,
        },
        retain: () => lifetime.retain(),
        ports: async (record, signal, event, assertTask) => {
            const capture = diagnostics.bind(record);
            const plainEvent = event;
            event = async (type, text) => {
                let value: unknown = text;
                try {
                    value = JSON.parse(text);
                } catch {}
                await capture?.(type, value);
                await plainEvent(type, text);
            };
            await capture?.("agent.run.context", {
                operatorBuildFingerprint: profile.diagnosticBuild ?? null,
                agentContractVersion: JSON.parse(record.contextJson!).context.contractVersion,
                implementationPin: JSON.parse(record.contextJson!).pin,
                machines: [profile.javascript].map(
                    ({
                        launcherImage,
                        guestMemoryMiB,
                        hostMemoryMiB,
                        cpus,
                        processes,
                        maximumFileBytes,
                        maximumMachines,
                    }) => ({
                        launcherImage,
                        guestMemoryMiB,
                        hostMemoryMiB,
                        cpus,
                        processes,
                        maximumFileBytes,
                        maximumMachines,
                    }),
                ),
                captureBaseline:
                    record.conversation.runs.length === 1 &&
                    record.checkpoint?.revision === 0 &&
                    record.checkpoint.pending === null,
                model: profile.models.map(({ ref, name, model, kind, maximumOutputTokens }) => ({
                    ref,
                    name,
                    model,
                    kind,
                    maximumOutputTokens,
                })),
                selectedModel: profile.agentModelRef,
                pi: Boolean(pi),
            });
            const client = agentGateway({
                gateway,
                authority,
                assertTask,
                contextJson: record.contextJson!,
                runId: record.conversation.runs.at(-1)!.id,
                signal,
                event,
                capture,
                secret: createSecretResolver(stores.contractSecrets.installations),
            });
            const base = await agentPorts({
                record,
                signal,
                event,
                profile,
                capture,
                gateway,
                bridges,
                workspaceExecutions,
                async claimWorkspace() {
                    const pin = JSON.parse(JSON.parse(record.contextJson!).pin);
                    await records.workspaceClaims.claim(JSON.stringify([instanceId, gateway.siteId, pin[0]]), {
                        format: "agent-workspace/v1",
                        workspaceId: conversationWorkspaceId(record),
                        privateOwner: record.owner,
                        conversationId: record.conversation.id,
                    });
                },
                client,
            });
            if (!pi) {
                return base;
            }
            try {
                const retained = await pi(record);
                return await piAgentPorts({
                    base,
                    ...retained,
                    record,
                    signal,
                    event,
                    client,
                    calls: systemCalls(gateway, client, signal, capture),
                    modelRef: profile.agentModelRef,
                });
            } catch (error) {
                await base.close();
                throw error;
            }
        },
    });
    const pending = new Map<typeof llm.jobs, Promise<void>>();
    const recovered = new Map<typeof llm.jobs, number>();
    let stopped = false;
    const tick = () => {
        if (stopped) {
            return;
        }
        for (const worker of [llm.jobs, sandbox.jobs, workspaces.jobs]) {
            if (pending.has(worker)) {
                continue;
            }
            const work = (async () => {
                if (Date.now() - (recovered.get(worker) ?? 0) > 30000) {
                    await worker.recover();
                    recovered.set(worker, Date.now());
                }
                await worker.runOne();
            })().finally(() => pending.delete(worker));
            pending.set(worker, work);
            void work.catch((error) => stores.logger.error("execution.worker.failed", {}, error));
        }
    };
    let recovery: Promise<void> | undefined;
    let usageCursor: string | null = null;
    let workspaceReconciledAt = 0;
    let historySweptAt = 0;
    const recoveryTimer = setInterval(() => {
        if (stopped || recovery) {
            return;
        }
        recovery = (async () => {
            await agents.recover();
            if (Date.now() - historySweptAt >= 30000) {
                historySweptAt = Date.now();
                await records.history.sweep();
                await retainEvidence.sweep();
            }
            if (workspaceRuntime && Date.now() - workspaceReconciledAt >= 10000) {
                workspaceReconciledAt = Date.now();
                await workspaceRuntime.tick(AbortSignal.timeout(10000));
            }
            usageCursor = await reconcileAgentUsage(records.agents, jobStore, instanceId, gateway.siteId, usageCursor);
        })()
            .catch((error) => stores.logger.error("agents.recovery.failed", {}, error))
            .finally(() => {
                recovery = undefined;
            });
    }, 1000);
    recoveryTimer.unref();
    const timer = setInterval(tick, 1000);
    timer.unref();
    let quiesced: Promise<void> | undefined;
    const quiesce = () =>
        (quiesced ??= (async () => {
            clearInterval(recoveryTimer);
            await agents.stop();
            await recovery;
        })());
    return {
        quiesce,
        services: {
            sandboxServices: { sandbox, workspaces },
            llmServices: { llm },
            agentServices: { agents, diagnostics: diagnostics.service(authority, records.agents) },
        },
        async stop() {
            const tasks = await Promise.allSettled([quiesce()]);
            stopped = true;
            clearInterval(timer);
            llm.jobs.stop();
            sandbox.jobs.stop();
            workspaces.jobs.stop();
            const workers = await Promise.allSettled([...pending.values()]);
            workspaceRuntime?.close();
            const physical = await Promise.allSettled([sandboxBackend.stop()]);
            const accounting = await Promise.allSettled([managedSandbox.settleStopped()]);
            if ([...physical, ...accounting].every((result) => result.status === "fulfilled")) {
                routes.retired();
            }
            routes.release();
            const failures = [...tasks, ...workers, ...physical, ...accounting].filter(
                (result): result is PromiseRejectedResult => result.status === "rejected",
            );
            if (failures.length) {
                throw new AggregateError(
                    failures.map((result) => result.reason),
                    "Execution shutdown requires reconciliation",
                );
            }
        },
    };
}
