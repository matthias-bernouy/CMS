import { PreparedDescriptions } from "./prepared";
import type {
    CapabilitySearchPage,
    ContractSummary,
    CallOptions,
    CapabilitySummary,
    CatalogueInput,
    CataloguePage,
    ClientOptions,
} from "../interfaces/client";
import { capabilityRequest } from "./invocation";
import { ClientHttp, UlviaClientError } from "./http";

export class UlviaClient {
    private readonly http: ClientHttp;
    private readonly prepared: PreparedDescriptions;
    clearSchemaCache(): void {
        this.prepared.clear();
    }
    constructor(options: ClientOptions) {
        this.http = new ClientHttp(options);
        this.prepared = new PreparedDescriptions(undefined, options.schemaStore);
    }
    async discover(input: CatalogueInput = {}, options: Pick<CallOptions, "signal"> = {}): Promise<CataloguePage> {
        const params = new URLSearchParams(
            Object.entries(input)
                .filter(([, value]) => value !== undefined)
                .map(([key, value]) => [key, String(value)]),
        );
        return this.http.json<CataloguePage>(
            await this.http.request(`/.cms/client/capabilities?${params}`, { signal: options.signal }),
        );
    }
    async search(
        query?: string,
        input: Pick<CatalogueInput, "cursor" | "limit" | "includeInput"> = {},
    ): Promise<CapabilitySearchPage> {
        const page = await this.discover({ ...input, query, limit: input.limit ?? (input.includeInput ? 3 : 5) });
        return {
            items: page.items.map(
                ({
                    contractId,
                    id,
                    description,
                    input: signature,
                    inputSchemaOmitted,
                    outputShape,
                    outputShapeOmitted,
                    behavior,
                }) => ({
                    contractId,
                    id,
                    description: description.slice(0, 240),
                    ...(signature ? { input: signature } : {}),
                    ...(inputSchemaOmitted ? { inputSchemaOmitted } : {}),
                    ...(outputShape ? { outputShape } : {}),
                    ...(outputShapeOmitted ? { outputShapeOmitted } : {}),
                    ...(input.includeInput ? { behavior } : {}),
                    ...(description.length > 240 ? { descriptionTruncated: true } : {}),
                }),
            ),
            nextCursor: page.nextCursor,
        };
    }
    async contracts(input: Pick<CatalogueInput, "cursor" | "limit"> = {}): Promise<CataloguePage<ContractSummary>> {
        const params = new URLSearchParams(
            Object.entries(input)
                .filter(([, value]) => value !== undefined)
                .map(([key, value]) => [key, String(value)]),
        );
        return this.http.json<CataloguePage<ContractSummary>>(
            await this.http.request(`/.cms/client/contracts?${params}`),
        );
    }
    async describe(
        contractId: string,
        capabilityId: string,
        options: Pick<CallOptions, "signal"> = {},
    ): Promise<CapabilitySummary> {
        const result = await this.discover({ contractId, capabilityId }, options);
        const description = result.items.find((item) => item.contractId === contractId && item.id === capabilityId);
        if (!description?.definitionJson) {
            throw new UlviaClientError("capability_not_found", 404);
        }
        return description;
    }
    async help(contractId: string, capabilityId: string) {
        const description = await this.describe(contractId, capabilityId);
        const definition = JSON.parse(description.definitionJson!);
        return {
            contractId,
            id: capabilityId,
            description: description.description,
            input: definition.input,
            behavior: description.behavior,
            output: {
                type: definition.output.type,
                fields: Object.keys(definition.output.properties ?? {}),
                shape: description.outputShape,
                shapeOmitted: description.outputShapeOmitted,
            },
            errors: definition.errors.map((error: { code: string; retryable: boolean }) => ({
                code: error.code,
                retryable: error.retryable,
            })),
            docs: description.docs,
        };
    }
    async call<T = unknown>(
        contractId: string,
        capabilityId: string,
        input: Readonly<Record<string, unknown>> = {},
        options: CallOptions = {},
    ): Promise<T> {
        if (contractId.length > 193 || capabilityId.length > 128) {
            throw new TypeError("Capability identity is too long");
        }
        options.signal?.throwIfAborted();
        const credential = await this.http.credentialKey();
        options.signal?.throwIfAborted();
        try {
            const description = await this.prepared.get(
                JSON.stringify([credential, contractId, capabilityId]),
                async (signal) => {
                    const value = await this.describe(contractId, capabilityId, { signal });
                    if ((await this.http.credentialKey()) !== credential) {
                        throw new Error("Credentials changed during capability discovery");
                    }
                    return value;
                },
                options.signal,
            );
            return await this.invoke<T>(description, input, options);
        } catch (error) {
            if (!options.signal?.aborted) {
                this.prepared.clear();
            }
            throw error;
        }
    }
    async invoke<T = unknown>(
        description: CapabilitySummary,
        input: Readonly<Record<string, unknown>> = {},
        options: CallOptions = {},
    ): Promise<T> {
        const request = capabilityRequest(description, input, options);
        if (request.binary) {
            throw new TypeError("Use download() for a binary capability result");
        }
        return this.http.json<T>(await this.http.request(request.path, request.init));
    }
    async download(
        description: CapabilitySummary,
        input: Readonly<Record<string, unknown>>,
        options: CallOptions = {},
    ): Promise<Response> {
        const request = capabilityRequest(description, input, options);
        if (!request.binary) {
            throw new TypeError("The capability does not return binary data");
        }
        const response = await this.http.request(request.path, request.init);
        if (!response.ok) {
            await this.http.json(response);
        }
        return response;
    }
    searchDocumentation(input: Readonly<Record<string, unknown>>) {
        return this.call("ulvia/cms.installations", "documentation.search", input);
    }
    readDocumentation(input: Readonly<Record<string, unknown>>) {
        return this.call("ulvia/cms.installations", "documentation.get", input);
    }
}
