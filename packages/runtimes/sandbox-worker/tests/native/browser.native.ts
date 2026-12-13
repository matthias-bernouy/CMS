import { expect } from "bun:test";
import { nativeWorkerFixture } from "./fixture.native";
const receipt = Bun.argv[2];
if (!receipt?.startsWith("/")) {
    throw new Error("An exact immutable workstation receipt is required");
}
const f = await nativeWorkerFixture(receipt);
const identity = { owner: "network-proof/provider-a", id: crypto.randomUUID() };
const signal = () => AbortSignal.timeout(360000);
const bridge = async () => ({ proof: "current-execution" });
let created = false;
try {
    console.log("stage: worker start");
    await f.start();
    const active = await f.client.create(identity, signal());
    created = true;
    console.log("stage: microVM booted");
    const tools = await f.client.execute(
        identity,
        active.incarnation,
        crypto.randomUUID(),
        `
        globalThis.runTool=async(args)=>{const p=Bun.spawn(args,{stdout:'pipe',stderr:'pipe'});const [out,err,status]=await Promise.all([new Response(p.stdout).text(),new Response(p.stderr).text(),p.exited]);if(status)throw Error(args[0]+': '+err.slice(-2000));return out};
        console.log('uid',await runTool(['id','-u']));
        console.log('root-device-readonly',await runTool(['sudo','blockdev','--getro','/dev/vda']));
        await runTool(['sudo','sh','-c','printf persistent-system > /etc/ulvia-workspace-proof']);
        console.log('system-overlay',await runTool(['cat','/etc/ulvia-workspace-proof']));
        const fs=await import('node:fs/promises');if((await fs.readdir('/sys/class/net')).some(name=>name!=='lo'))throw Error('Unexpected network interface');
        if(await Bun.file('/dev/kvm').exists()||await Bun.file('/var/run/docker.sock').exists())throw Error('Host controls exposed');
        console.log('proxy',process.env.HTTPS_PROXY);
        console.log('npm',await runTool(['npm','install','--prefix','/workspace/dependencies','is-number@7.0.0','--no-audit','--no-fund']));
        console.log('pip',await runTool(['pip','install','six==1.17.0','--no-cache-dir']));
        console.log('apt-update',await runTool(['sudo','apt-get','update','-qq']));
        console.log('apt-install',await runTool(['sudo','apt-get','install','-y','--no-install-recommends','tree']));
        console.log('tools-installed');
    `,
        bridge,
        signal(),
    );
    await Bun.write(f.directory + "/tools.json", JSON.stringify(tools));
    expect(tools.error, tools.error ?? "").toBeNull();
    expect(tools.output).toContain("tools-installed");
    console.log("stage: npm pip apt installed");
    const browsing = await f.client.execute(
        identity,
        active.incarnation,
        crypto.randomUUID(),
        `
        const {launchBrowser}=await import('/opt/ulvia/browser.mjs');
        const server=Bun.serve({hostname:'127.0.0.1',port:0,fetch:()=>new Response('<style>button:hover{color:rgb(255,0,0)}</style><button id="menu" onclick="this.nextElementSibling.hidden=false">Menu</button><div id="items" hidden>Opened submenu</div>',{headers:{'content-type':'text/html'}})});
        const browser=await launchBrowser();
        try {
            const page=await browser.newPage({viewport:{width:800,height:600}});
            const local=await page.goto('http://127.0.0.1:'+server.port);if(local.status()!==200)throw Error('Local preview status '+local.status());
            await page.locator('#menu').hover();
            if(await page.locator('#menu').evaluate(e=>getComputedStyle(e).color)!=='rgb(255, 0, 0)')throw Error('Hover failed');
            await page.locator('#menu').click();
            if(!await page.locator('#items').isVisible())throw Error('Menu did not open');
            await page.screenshot({path:'/workspace/menu-proof.png'});
            await page.goto('https://example.com',{waitUntil:'domcontentloaded',timeout:30000});
            if(!(await page.title()).includes('Example'))throw Error('Public navigation failed');
            console.log('real-click-hover-and-public-navigation-ok');
        } finally {await browser.close();server.stop(true)}
        let refused=0;
        for(const url of ['https://127.0.0.1','https://192.168.1.1','https://10.0.0.1','https://169.254.169.254','https://[::1]']){
            try{await fetch(url,{proxy:process.env.HTTPS_PROXY,signal:AbortSignal.timeout(2000)});}catch{refused++;}
        }
        if(refused!==5)throw Error('Private destination reached');
        const net=await import('node:net');
        for(const host of ['1.1.1.1','192.168.1.1']){
            await new Promise((resolve,reject)=>{const socket=net.createConnection({host,port:443});const timer=setTimeout(()=>{socket.destroy();resolve(null)},1500);socket.once('error',()=>{clearTimeout(timer);resolve(null)});socket.once('connect',()=>{clearTimeout(timer);socket.destroy();reject(Error('Direct network bypass'))})});
        }
        globalThis.retainedProof=42;await Bun.write('/workspace/persistent-proof.txt','saved');
        console.log('network-policy-ok');
    `,
        bridge,
        signal(),
    );
    await Bun.write(f.directory + "/browser.json", JSON.stringify(browsing));
    expect(browsing.error, browsing.error ?? "").toBeNull();
    expect(browsing.output).toContain("network-policy-ok");
    console.log("stage: real browser interactions and network refusals passed");
    await f.client.suspend(identity, active.incarnation, signal());
    console.log("stage: snapshot saved");
    await f.stop();
    await f.start();
    const restored = await f.client.resume(identity, active.incarnation, signal());
    const resumed = await f.client.execute(
        identity,
        restored.incarnation,
        crypto.randomUUID(),
        `
        if(globalThis.retainedProof!==42)throw Error('Memory lost');
        if(await Bun.file('/workspace/persistent-proof.txt').text()!=='saved')throw Error('File lost');
        if(await runTool(['cat','/etc/ulvia-workspace-proof'])!=='persistent-system')throw Error('System overlay lost');
        if(!(await runTool(['tree','--version'])).includes('tree'))throw Error('System package lost');
        if(!(await runTool(['python','-c','import six;print(six.__version__)'])).includes('1.17.0'))throw Error('Python dependency lost');
        if(!(await import('/workspace/dependencies/node_modules/is-number/index.js')).default(42))throw Error('Node dependency lost');
        const {launchBrowser}=await import('/opt/ulvia/browser.mjs');const browser=await launchBrowser();try{const page=await browser.newPage();await page.goto('https://example.com');console.log(await page.title())}finally{await browser.close()}
        console.log('restored-tools-overlay-files-and-egress-ok');
    `,
        bridge,
        signal(),
    );
    await Bun.write(f.directory + "/resume.json", JSON.stringify(resumed));
    expect(resumed.error, resumed.error ?? "").toBeNull();
    expect(resumed.output).toContain("restored-tools-overlay-files-and-egress-ok");
    console.log(
        JSON.stringify({
            passed: true,
            directory: f.directory,
            realBrowserInteractions: true,
            publicEgress: true,
            privateAndDirectNetworkRefused: true,
            dependenciesAndSystemOverlayRestored: true,
        }),
    );
} finally {
    if (created) {
        const current = await f.client.get(identity, signal()).catch(() => null);
        if (current) {
            await f.client.remove(identity, current.incarnation, current.revision, signal());
        }
    }
    await f.cleanup();
}
