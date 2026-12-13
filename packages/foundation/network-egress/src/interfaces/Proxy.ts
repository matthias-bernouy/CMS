import type { Socket } from "node:net";
export type PublicProxyOptions = Readonly<{
    socketPath: string;
    maximumConnections: number;
    maximumRequests: number | null;
    maximumBytes: number | null;
    connectionSeconds: number;
    authorize(): Promise<void>;
    /** Optional exact destinations narrow public access; never grant private addresses. */
    hosts: readonly string[] | null;
    /** Additional host-owned addresses are denied even when globally routable. */
    deniedAddresses?: readonly string[];
    connectionRate?: Readonly<{ perSecond: number; burst: number }>;
}>;
export type ProxyNetwork = Readonly<{
    resolve(host: string): Promise<readonly string[]>;
    dial(address: string, port: number): Socket;
}>;
