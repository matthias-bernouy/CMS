export type Variant = "mcp" | "mcp-code" | "sdk";
export type Connection = { origin: string; token: string; prompt: string };

export type ModelSettings = {
    model: string;
    reasoning: string;
    workspace?: string;
    sdkPackage?: string;
    commandLimit?: number;
};
