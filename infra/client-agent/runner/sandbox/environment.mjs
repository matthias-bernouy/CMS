import { spawn } from "node:child_process";
export function environment(config) {
    const executeTool = {
        name: "environment_execute",
        description:
            "Run a shell command in your isolated Linux environment with Node and Bun. Files and processes are confined to that container; the Ulvia SDK is installed only in the SDK variant. Keep output focused and never print credentials.",
        inputSchema: {
            type: "object",
            properties: { command: { type: "string" }, timeoutMs: { type: "integer", minimum: 1, maximum: 60000 } },
            required: ["command"],
            additionalProperties: false,
        },
    };
    let calls = 0;
    async function execute(input, program) {
        if (++calls > 60 || typeof (program ?? input.command) !== "string") {
            throw new Error("Execution command budget exceeded or invalid input");
        }
        const code = program
            ? `const mcp={call:async(name,args)=>{const response=await fetch(process.env.ULVIA_BENCH_ORIGIN+'/bench/mcp',{method:'POST',headers:{authorization:'Bearer '+process.env.ULVIA_BENCH_PAT,'content-type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name,arguments:args}})});const message=await response.json();if(message.error){throw new Error(JSON.stringify(message.error));}return message.result;}};\n${program}`
            : undefined;
        const child = spawn(
            "docker",
            [
                "exec",
                config.worker,
                "timeout",
                "--signal=KILL",
                String(Math.ceil((input.timeoutMs ?? 30000) / 1000)),
                ...(code ? ["node", "--input-type=module", "-e", code] : ["sh", "-lc", input.command]),
            ],
            {
                stdio: ["ignore", "pipe", "pipe"],
            },
        );
        let stdout = "",
            stderr = "";
        child.stdout.on("data", (data) => {
            stdout += data.toString();
            if (stdout.length > 65536) {
                child.kill();
            }
        });
        child.stderr.on("data", (data) => {
            stderr += data.toString();
            if (stderr.length > 65536) {
                child.kill();
            }
        });
        const timer = setTimeout(() => child.kill(), Math.min(input.timeoutMs ?? 30000, 60000));
        const exitCode = await new Promise((resolve) => child.on("close", resolve));
        clearTimeout(timer);
        return {
            content: [
                {
                    type: "text",
                    text: JSON.stringify({ exitCode, stdout: stdout.slice(0, 65536), stderr: stderr.slice(0, 65536) }),
                },
            ],
            ...(exitCode !== 0 ? { isError: true } : {}),
        };
    }
    return { executeTool, execute };
}
