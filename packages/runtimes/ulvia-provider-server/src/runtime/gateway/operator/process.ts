import type { ProcessSample } from "@bernouy/monitoring";

/** Process-wide resources: CPU uses one core as 100%, never apportioned to logical instances. */
export function processSampler(): () => ProcessSample {
    const nodeId = crypto.randomUUID();
    let previous = process.cpuUsage();
    let time = performance.now();
    let sample: ProcessSample = {
        nodeId,
        sampledAt: new Date().toISOString(),
        uptimeSeconds: process.uptime(),
        cpuPercent: 0,
        residentBytes: process.memoryUsage().rss,
    };
    return () => {
        const now = performance.now();
        if (now - time >= 1000) {
            const usage = process.cpuUsage();
            sample = {
                nodeId,
                sampledAt: new Date().toISOString(),
                uptimeSeconds: process.uptime(),
                cpuPercent: Math.min(
                    100000,
                    Math.max(
                        0,
                        ((usage.user - previous.user + usage.system - previous.system) / ((now - time) * 1000)) * 100,
                    ),
                ),
                residentBytes: process.memoryUsage().rss,
            };
            previous = usage;
            time = now;
        }
        return sample;
    };
}
