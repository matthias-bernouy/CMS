import { agentProtocol } from "@bernouy/agents";
import { beforeDispatchBackoff } from "./state/recovery/backpressure";
import { withAgentTrace } from "./state/identity";
import { currentTraceContext } from "@bernouy/logging/tracing";
import type { CaptureEvidence } from "../stores/diagnostics/composition";
import { AgentImageProvenance } from "./media/provenance";
import { GatewayDispatchRejected, GatewayError } from "@bernouy/cms-gateway";
import { WorkspaceBridgeRefusal } from "@bernouy/sandbox/worker";
import { AgentCommandAttempts } from "./state/recovery/attempts";
import { isAgentContractId } from "./state/contracts";
import { agentImages } from "./media/images";
import { AgentBinaryTransfers } from "./media/transfers";
import { workspaceArtifacts } from "./media/artifacts";
import { binaryOperation } from "./media/transferSchema";
import type { BinaryOperation } from "./media/transferSchema";
import { createHash } from "node:crypto";
import { taskIdempotencyKey } from "./state/identity";
import { taskAllows } from "@bernouy/agents";
import { providerCredentialFingerprint } from "@bernouy/cms-gateway/access/providers";
import { CapabilityClientCatalogue, collectClientContracts } from "@bernouy/cms-gateway/client";
import type { ClientCatalogueRequest } from "@bernouy/cms-gateway/client";
import type { createProviderGateway } from "../../../../gateway/createProviderGateway";
import type { AgentAuthority } from "@bernouy/agents";
import { validateRetainedGrants } from "./authority";
import type { RetainedAgentAuthority } from "./authority";
/** Declared errors are tool observations; they do not stop the whole Agent. */
class DeclaredCapabilityRefusal extends WorkspaceBridgeRefusal {}
type Gateway = Awaited<ReturnType<typeof createProviderGateway>>;
/** Host-only service client. Guest code receives neither credentials nor delegation tickets. */
export function agentGateway(options: {
    gateway: Gateway;
    authority: AgentAuthority;
    assertTask(): Promise<void>;
    contextJson: string;
    runId: string;
    capture?: CaptureEvidence;
    secret: (reference: string) => Promise<string | null | undefined>;
    signal: AbortSignal;
    event: (type: string, text: string) => Promise<void>;
}) {
    const { gateway, contextJson, signal } = options;
    const retained: RetainedAgentAuthority = JSON.parse(contextJson);
    const grants = validateRetainedGrants(retained);
    const durable =
        retained.context.invocation?.contractId === "ulvia/agents" &&
        agentProtocol(retained.context.contractVersion).durable;
    const agentContractId = retained.context.invocation?.contractId;
    if (!isAgentContractId(agentContractId)) {
        throw new Error("Unrecognized retained Agent identity");
    }
    const attempts = new AgentCommandAttempts();
    let calls = 0;
    let businessCommands = 0;
    const sdkValidationErrors: { method: string; message: string }[] = [];
    const refusals: {
        contractId: string;
        capabilityId: string;
        code: string;
        diagnostic: string;
    }[] = [];
    const documents = new Map<string, { path: string; offset: number; reads: number }>();
    const current = async () => {
        signal.throwIfAborted();
        await beforeDispatchBackoff(
            () => options.assertTask(),
            signal,
            async (milliseconds) => {
                await options.event("authorization.backpressure", JSON.stringify({ milliseconds, dispatched: false }));
            },
        );
    };
    const cleanupProvider = async () => {
        const route = await gateway.routes.resolve(gateway.siteId, agentContractId);
        if (
            !route ||
            JSON.stringify([
                route.selection.installationId,
                route.requestedRelease.admission.digest,
                route.manifest.admission.digest,
            ]) !== retained.pin ||
            !(await gateway.routes.isCurrent(route))
        ) {
            throw new Error("Agent Provider association changed");
        }
        const ref = route?.installation.installation.gatewayTokenRef;
        const token = ref ? await options.secret(ref) : null;
        if (!route || !token) {
            throw new Error("Agent Provider connection unavailable");
        }
        return {
            kind: "provider" as const,
            installationId: route.selection.installationId,
            credentialFingerprint: providerCredentialFingerprint(token),
        };
    };
    const provider = async () => {
        await current();
        return cleanupProvider();
    };
    const transfers = new AgentBinaryTransfers(async (value) => {
        await options.capture?.("file.transfer", value);
    });
    const provenance = new AgentImageProvenance();
    const images = agentImages({
        gateway,
        actor: cleanupProvider,
        current,
        signal,
        event: options.event,
        capture: options.capture,
    });
    const artifact = workspaceArtifacts({ transfers, images, capture: options.capture, event: options.event });
    // Only host-created contexts from this bridge admission can reuse its catalogue check.
    // provider() still rechecks authority before every dispatch and backpressure retry.
    const authorizedContexts = new WeakSet<object>();
    const catalogue = new CapabilityClientCatalogue({
        contracts: async (catalogueContext, contractId) => {
            if (!authorizedContexts.has(catalogueContext)) {
                await current();
            }
            const selected = await gateway.selections.get(gateway.siteId);
            const ids = contractId
                ? [contractId]
                : [...new Set(selected?.plan.selections.map((item) => item.contractId) ?? [])];
            return collectClientContracts(
                ids,
                async (id) => await gateway.invoker.resolveContract({ siteId: gateway.siteId, contractId: id }),
            );
        },
    });
    const context = { siteId: gateway.siteId, actor: retained.actor, signal };
    const authorizeCatalogue = async () => {
        await current();
        const authorized = { ...context };
        authorizedContexts.add(authorized);
        return authorized;
    };
    const unavailable = (input: ClientCatalogueRequest, code: string): never => {
        const message = `SDK catalogue lookup ${JSON.stringify([input.contractId ?? null, input.capabilityId ?? null])} refused (${code}). No capability was dispatched. Discover exact currently selected identities with ulvia.search(query, {includeInput:true}) or ulvia.contracts({limit:20}); do not invent contract or capability aliases. This is not evidence that the whole service is unavailable.`;
        sdkValidationErrors.push({ method: "catalogue", message: message.slice(0, 512) });
        if (sdkValidationErrors.length > 4) {
            sdkValidationErrors.shift();
        }
        throw new WorkspaceBridgeRefusal(message);
    };
    const read = async (input: ClientCatalogueRequest, catalogueContext = context) => {
        try {
            return await catalogue.read(input, catalogueContext);
        } catch (error) {
            if (error instanceof GatewayError) {
                unavailable(input, error.code);
            }
            throw error;
        }
    };
    const transferBinding = (contractId: string, capabilityId: string, input: Record<string, unknown>) =>
        createHash("sha256")
            .update(JSON.stringify([contractId, capabilityId, input]))
            .digest("hex");
    const performCall = async (
        contractId: string,
        capabilityId: string,
        input: Record<string, unknown>,
        key?: string,
        binary?: BinaryOperation,
        admitted?: typeof context,
    ) => {
        const checked = admitted ?? (await authorizeCatalogue());
        const description = (await read({ contractId, capabilityId }, checked)).items[0];
        if (!description) {
            return unavailable({ contractId, capabilityId }, "capability_not_found");
        }
        if (
            grants !== null &&
            (((description.behavior.effect === "command" ||
                (description.behavior.sensitive && contractId !== "ulvia/cms.content")) &&
                !taskAllows(grants, contractId, capabilityId, input)) ||
                ["ulvia/agents", "ulvia/cms.agents", "ulvia/cms.hosting", "ulvia/sandbox", "ulvia/llm"].includes(
                    contractId,
                ))
        ) {
            throw new Error("Capability requires separate administration authority");
        }
        if (binary?.action === "download" && description.behavior.effect !== "query") {
            throw new WorkspaceBridgeRefusal("A file download requires a query capability; no command was dispatched.");
        }
        if (
            options.capture &&
            contractId === "ulvia/cms.content" &&
            description.version === "2.0.0" &&
            typeof input.id === "string" &&
            [
                "pages.update",
                "pages.delete",
                "pages.publish",
                "pages.rename",
                "pages.update-route",
                "pages.update-seo",
                "pages.update-indexing",
            ].includes(capabilityId)
        ) {
            try {
                await call("ulvia/cms.content", "pages.get", { id: input.id });
                await options.capture("resource.before.reference", {
                    contractId,
                    capabilityId,
                    id: input.id,
                    expectedRevision: input.expectedRevision,
                    source: "preceding child pages.get observation",
                });
            } catch {
                await options.capture("resource.before.unavailable", {
                    contractId,
                    capabilityId,
                    id: input.id,
                    reason: "Read unavailable; inspect retained child observation. No write dispatched by this check.",
                });
            }
        }
        const binding = transferBinding(contractId, capabilityId, input);
        const transfer = binary && binary.action !== "download" ? transfers.prepare(binding, binary) : null;
        if (transfer?.handled) {
            return transfer.value;
        }
        const body = transfer && !transfer.handled ? transfer.body : null;
        if (transfer && !transfer.handled) {
            await transfer.recordEvidence();
        }
        let ticket: string | undefined;
        let attempt: ReturnType<AgentCommandAttempts["begin"]> | undefined;
        let confirmed = false;
        try {
            const route = await gateway.routes.resolve(gateway.siteId, agentContractId);
            if (!route) {
                throw new Error("Agent route unavailable");
            }
            await options.event("capability.request", JSON.stringify({ contractId, capabilityId, input }));
            if (description.behavior.effect === "command") {
                businessCommands++;
            }
            if (description.behavior.effect === "command") {
                attempt = attempts.begin(
                    {
                        contractId,
                        version: description.version,
                        capabilityId,
                        input,
                        ...(transfer && !transfer.handled
                            ? { binaryDigest: transfer.digest, binaryContentType: transfer.body.contentType }
                            : {}),
                    },
                    description.behavior.idempotency === "keyed"
                        ? key === undefined
                            ? crypto.randomUUID()
                            : taskIdempotencyKey(options.runId, contractId, capabilityId, key)
                        : undefined,
                    description.behavior.idempotency === "natural",
                );
            }
            const payload = body ? new Uint8Array(await new Response(body.stream).arrayBuffer()) : null;
            const result = await beforeDispatchBackoff(
                async () => {
                    const currentActor = await provider();
                    if (ticket) {
                        await gateway.delegations.close({
                            siteId: gateway.siteId,
                            ticket,
                            requestId: retained.context.requestId,
                        });
                        ticket = undefined;
                    }
                    ticket = (
                        await gateway.delegations.issue({
                            siteId: gateway.siteId,
                            requestId: retained.context.requestId,
                            installationId: currentActor.installationId,
                            contractId: agentContractId,
                            version: route.requestedRelease.admission.release.version,
                            digest: route.requestedRelease.admission.digest,
                            capabilityId:
                                retained.context.invocation!.capabilityId === "runs.start"
                                    ? "runs.start"
                                    : "runs.create",
                            actor: retained.actor,
                            deadline: Date.now() + 15000,
                        })
                    )?.ticket;
                    if (!ticket) {
                        throw new Error("Task delegation refused");
                    }
                    return gateway.invoker.invoke({
                        siteId: gateway.siteId,
                        contractId,
                        capabilityId,
                        input,
                        actor: currentActor,
                        trace: currentTraceContext() ?? retained.context.trace,
                        ...(body && payload ? { binaryBody: { ...body, stream: new Blob([payload]).stream() } } : {}),
                        ...(ticket ? { delegationTicket: ticket } : {}),
                        ...(attempt?.key ? { idempotencyKey: attempt.key } : {}),
                        signal,
                    });
                },
                signal,
                async (milliseconds) => {
                    await options.event(
                        "capability.backpressure",
                        JSON.stringify({ contractId, capabilityId, milliseconds, dispatched: false }),
                    );
                },
            );
            if (result.kind === "binary") {
                if (binary?.action === "download") {
                    const metadata = await transfers.capture(binding, result.stream, result.contentType, signal);
                    await options.event("binary.received", JSON.stringify({ contractId, capabilityId, ...metadata }));
                    confirmed = true;
                    return metadata;
                }
                const attached = await images.attach(
                    result.stream,
                    result.contentType,
                    provenance.label(contractId, capabilityId, input),
                );
                confirmed = true;
                return attached;
            }
            if (result.kind === "declared-error") {
                refusals.push({
                    contractId,
                    capabilityId,
                    code: result.errorCode,
                    diagnostic: JSON.stringify(result.output ?? {}).slice(0, 4096),
                });
                if (refusals.length > 4) {
                    refusals.shift();
                }
                await options.event(
                    "capability.refused",
                    JSON.stringify({ contractId, capabilityId, code: result.errorCode, output: result.output }),
                );
                const message = `Capability refused (${result.errorCode}): ${JSON.stringify(result.output ?? {})}. Inspect current resource state before any corrected request.`;
                throw new DeclaredCapabilityRefusal(message);
            }
            if (result.kind === "success" && binary?.action === "download") {
                throw new WorkspaceBridgeRefusal("The query did not return a binary response; no file was downloaded.");
            }
            if (result.kind !== "success") {
                throw new Error("Capability outcome is unavailable");
            }
            if (contractId === "ulvia/cms.installations" && capabilityId === "documentation.get") {
                const reference = input.reference as { path?: unknown } | undefined;
                if (typeof reference?.path === "string") {
                    const key = JSON.stringify([input.reference, input.offset ?? 0]);
                    const previous = documents.get(key);
                    if (documents.size >= 24 && !documents.has(key)) {
                        documents.delete(documents.keys().next().value!);
                    }
                    documents.set(key, {
                        path: reference.path,
                        offset: Number(input.offset ?? 0),
                        reads: (previous?.reads ?? 0) + 1,
                    });
                }
            }
            provenance.record(contractId, capabilityId, input, result.output);
            await options.event(
                "capability.result",
                JSON.stringify({ contractId, capabilityId, result: result.output }),
            );
            confirmed = true;
            return result.output;
        } catch (error) {
            const known =
                error instanceof GatewayDispatchRejected ||
                (error instanceof GatewayError && error.code === "invalid_input");
            if (known) {
                attempts.refusedBeforeDispatch(attempt);
            }
            if (!(error instanceof DeclaredCapabilityRefusal)) {
                await options.event(
                    "capability.failed",
                    JSON.stringify({
                        contractId,
                        capabilityId,
                        outcome: known ? "refused-before-dispatch" : "requires-inspection",
                        code: error instanceof GatewayError ? error.code : "unavailable",
                    }),
                );
            }
            if (error instanceof GatewayError && error.code === "invalid_input") {
                const item = (await read({ contractId, capabilityId, includeInput: true })).items[0];
                const schema = item && "input" in item ? item.input : null;
                throw new WorkspaceBridgeRefusal(
                    `Input rejected before dispatch for ${contractId}/${capabilityId}. No operation was performed. Use the exact input schema: ${JSON.stringify(schema).slice(0, 6000)}`,
                );
            }
            if (!(error instanceof WorkspaceBridgeRefusal)) {
                throw new WorkspaceBridgeRefusal(
                    `No confirmed result for ${contractId}/${capabilityId}. Inspect current resources and operation status through the SDK; continue independent authorized work. Do not assume success or repeat a non-idempotent operation blindly.`,
                );
            }
            throw error;
        } finally {
            if (ticket) {
                await gateway.delegations.close({
                    siteId: gateway.siteId,
                    ticket,
                    requestId: retained.context.requestId,
                });
            }
            if (confirmed) {
                attempts.confirm(attempt);
            }
        }
    };
    const call = (...args: Parameters<typeof performCall>) =>
        withAgentTrace(retained.context.trace, () => performCall(...args));
    return {
        provider,
        cleanupProvider,
        trace: () => retained.context.trace,
        images: images.references,
        activity: () => ({
            sdkCallsUsed: calls,
            sdkCallsRemaining: durable ? null : Math.max(0, 80 - calls),
            businessCommandsAttempted: businessCommands,
            recentRefusals: refusals,
            sdkValidationErrors,
            unconfirmedCommands: attempts.list(),
            documentsRead: [...documents.values()].slice(-24),
        }),
        async bridge(method: string, args: unknown[]) {
            const checked = await authorizeCatalogue();
            const invalid = (message: string): never => {
                sdkValidationErrors.push({ method: method.slice(0, 64), message: message.slice(0, 512) });
                if (sdkValidationErrors.length > 4) {
                    sdkValidationErrors.shift();
                }
                throw new WorkspaceBridgeRefusal(message);
            };
            if (
                !Number.isSafeInteger(++calls) ||
                (!durable && calls > 80) ||
                !Array.isArray(args) ||
                JSON.stringify(args).length > 128000
            ) {
                invalid("SDK call budget or input size exceeded; no capability was dispatched by this request.");
            }
            if (durable) {
                await options.event("sdk.request", JSON.stringify({ method: method.slice(0, 64) }));
            }
            const object = (value: unknown) => {
                if (!value || typeof value !== "object" || Array.isArray(value)) {
                    invalid(`ulvia.${method}: an options/input object is required; no capability was dispatched.`);
                }
                return value as Record<string, unknown>;
            };
            const identity = (value: unknown): string => {
                if (typeof value !== "string" || value.length > 193) {
                    return invalid(
                        method === "search"
                            ? "Use ulvia.search(query, options): query must be a string of at most 193 characters. For an object request use ulvia.discover({query, ...options}). No capability was dispatched."
                            : `ulvia.${method}: contract/capability identities must be strings of at most 193 characters; no capability was dispatched.`,
                    );
                }
                return value;
            };
            switch (method) {
                case "artifact":
                    return withAgentTrace(retained.context.trace, () => artifact(args));
                case "contracts":
                    return catalogue.contracts(object(args[0] ?? {}) as ClientCatalogueRequest, context);
                case "search":
                    return read({ ...object(args[1] ?? {}), query: identity(args[0] ?? "") });
                case "discover":
                    return read(object(args[0] ?? {}));
                case "describe":
                case "help": {
                    const item = (
                        await read({
                            contractId: identity(args[0]),
                            capabilityId: identity(args[1]),
                            includeInput: true,
                        })
                    ).items[0];
                    if (!item) {
                        return unavailable(
                            { contractId: String(args[0]), capabilityId: String(args[1]) },
                            "capability_not_found",
                        );
                    }
                    return method === "describe" && item?.definitionJson
                        ? { ...JSON.parse(item.definitionJson), contractId: item.contractId, version: item.version }
                        : item;
                }
                case "searchDocumentation":
                    return call(
                        "ulvia/cms.installations",
                        "documentation.search",
                        object(args[0]),
                        undefined,
                        undefined,
                        checked,
                    );
                case "readDocumentation":
                    return call(
                        "ulvia/cms.installations",
                        "documentation.get",
                        object(args[0]),
                        undefined,
                        undefined,
                        checked,
                    );
                case "call": {
                    const settings = object(args[3] ?? {});
                    if (Object.keys(settings).some((key) => !["idempotencyKey", "binary"].includes(key))) {
                        return invalid("Unsupported call options; use the installed workspace SDK file helpers.");
                    }
                    const parsed =
                        settings.binary === undefined ? undefined : binaryOperation.safeParse(settings.binary);
                    if (parsed && !parsed.success) {
                        return invalid("Invalid binary transfer descriptor; no capability was dispatched.");
                    }
                    // These operations only consume an already admitted private handle.
                    // bridge() checked current authority above; remote begin/commit/download still use full discovery.
                    if (
                        parsed?.success &&
                        (parsed.data.action === "read" ||
                            parsed.data.action === "write" ||
                            parsed.data.action === "release")
                    ) {
                        const local = transfers.prepare(
                            transferBinding(identity(args[0]), identity(args[1]), object(args[2] ?? {})),
                            parsed.data,
                        );
                        if (!local.handled) {
                            throw new Error("A local transfer operation cannot dispatch a capability");
                        }
                        return local.value;
                    }
                    return call(
                        identity(args[0]),
                        identity(args[1]),
                        object(args[2] ?? {}),
                        settings.idempotencyKey === undefined ? undefined : identity(settings.idempotencyKey),
                        parsed?.data,
                        checked,
                    );
                }
                default:
                    return invalid(
                        "Unknown SDK method. Use the SDK methods in the host instructions; no capability was dispatched.",
                    );
            }
        },
        async close() {
            transfers.close();
            await withAgentTrace(retained.context.trace, () => images.close());
        },
    };
}
