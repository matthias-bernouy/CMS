import { BlockList, isIP } from "node:net";
import type { ProxyNetwork } from "../interfaces/Proxy";
const denied = new BlockList();
for (const [network, bits] of [
    ["0.0.0.0", 8],
    ["10.0.0.0", 8],
    ["100.64.0.0", 10],
    ["127.0.0.0", 8],
    ["169.254.0.0", 16],
    ["172.16.0.0", 12],
    ["192.0.0.0", 24],
    ["192.0.2.0", 24],
    ["192.88.99.0", 24],
    ["192.168.0.0", 16],
    ["198.18.0.0", 15],
    ["198.51.100.0", 24],
    ["203.0.113.0", 24],
    ["224.0.0.0", 4],
    ["240.0.0.0", 4],
] as const) {
    denied.addSubnet(network, bits, "ipv4");
}
denied.addAddress("168.63.129.16", "ipv4");
export function publicIpv4(address: string): boolean {
    return isIP(address) === 4 && !denied.check(address, "ipv4");
}
export function destination(value: string, tunnel: boolean, hosts: readonly string[] | null): URL {
    if (value.length > 4096 || /[\s\u0000-\u001f]/u.test(value)) {
        throw new Error("Invalid proxy destination");
    }
    const url = new URL(tunnel ? `https://${value}` : value);
    if (
        url.username ||
        url.password ||
        url.hash ||
        url.hostname.endsWith(".") ||
        url.protocol !== (tunnel ? "https:" : "http:") ||
        (url.port && url.port !== (tunnel ? "443" : "80")) ||
        (tunnel && (url.pathname !== "/" || url.search)) ||
        (hosts !== null && !hosts.includes(url.hostname))
    ) {
        throw new Error("Proxy destination is not allowed");
    }
    return url;
}
export async function resolvePublic(url: URL, network: ProxyNetwork): Promise<string> {
    const literal = isIP(url.hostname);
    const addresses = literal
        ? [url.hostname]
        : await Promise.race([
              network.resolve(url.hostname),
              new Promise<never>((_resolve, reject) => {
                  const timer = setTimeout(() => reject(new Error("Proxy DNS deadline exceeded")), 3000);
                  timer.unref();
              }),
          ]);
    if (!addresses.length || addresses.length > 32 || addresses.some((address) => !publicIpv4(address))) {
        throw new Error("Proxy DNS contains an unavailable or non-public IPv4 address");
    }
    return addresses[0]!;
}
