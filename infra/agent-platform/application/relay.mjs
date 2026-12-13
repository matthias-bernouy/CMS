import { createServer, connect } from "node:net";
const target = process.argv[2];
// Gateway request deadlines remain authoritative; allow admitted snapshot transitions to finish.
const idleMilliseconds = 420000;
let active = 0;
createServer((client) => {
    if (active >= 64) {
        client.destroy();
        return;
    }
    active++;
    const peer = connect({ host: target, port: 5103 });
    client.setTimeout(idleMilliseconds, () => client.destroy());
    peer.setTimeout(idleMilliseconds, () => peer.destroy());
    client.on("error", () => peer.destroy());
    peer.on("error", () => client.destroy());
    client.once("close", () => {
        active--;
        peer.destroy();
    });
    peer.once("close", () => client.destroy());
    client.pipe(peer);
    peer.pipe(client);
}).listen(5103, "0.0.0.0");
