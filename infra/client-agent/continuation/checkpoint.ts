import { constants } from "node:fs";
import { open } from "node:fs/promises";
export async function readCheckpoint(path: string): Promise<string> {
    const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
        const stat = await file.stat();
        if (!stat.isFile() || stat.size > 65536) {
            throw new Error("Checkpoint must be a bounded regular file");
        }
        const bytes = Buffer.alloc(65537);
        const { bytesRead } = await file.read(bytes, 0, bytes.length, 0);
        if (bytesRead > 65536) {
            throw new Error("Checkpoint exceeds its byte budget");
        }
        return bytes.subarray(0, bytesRead).toString("utf8");
    } finally {
        await file.close();
    }
}
