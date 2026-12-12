import type { CollectionExampleFrame } from "@bernouy/repository/collections/build";

export function exampleExplorer(frames: readonly CollectionExampleFrame[]): ReadonlyMap<string, Blob> {
    const escape = (text: string) => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll('"', "&quot;");
    const options = frames
        .map(
            (frame, i) =>
                `<option value="${i}">${frame.path.startsWith("presentations/") ? "Bloc: " : "Usage: "}${escape(frame.label)} — ${escape(frame.previewId)} (${frame.width} × ${frame.height})</option>`,
        )
        .join("");
    const data = JSON.stringify(frames).replaceAll("<", "\\u003c");
    const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Collection explorer</title><link rel="stylesheet" href="explorer.css"><script src="explorer.js" defer></script></head>
<body><header><label>Presentation or usage <select id="example">${options}</select></label>
<label>Viewport <select id="viewport"><option value="authored">Authored</option><option value="390">Mobile</option><option value="768">Tablet</option><option value="1280">Desktop</option></select></label><button type="button" id="reset">Reset example</button></header>
<main><iframe id="frame" title="Interactive collection example" sandbox="allow-scripts"></iframe></main></body></html>`;
    const script = `const frames=${data};const select=document.getElementById("example");const frame=document.getElementById("frame");function show(){const item=frames[Number(select.value)];frame.width=document.getElementById("viewport").value==="authored"?String(item.width):document.getElementById("viewport").value;frame.height=String(item.height);frame.src=item.path;}select.addEventListener("change",show);document.getElementById("viewport").addEventListener("change",show);document.getElementById("reset").addEventListener("click",show);show();`;
    const css = `html{color-scheme:light dark;font:16px/1.5 system-ui}body{margin:0;background:light-dark(#f1f3f5,#17191c);color:light-dark(#202328,#e4e6eb)}header{padding:16px;display:flex;flex-wrap:wrap;gap:12px;align-items:center}h1{font-size:20px;font-weight:500}label{display:inline-flex;flex-wrap:wrap;gap:8px;align-items:center}select,button{font:inherit;padding:8px;max-width:100%}main{padding:20px;overflow:auto}iframe{display:block;border:0;background:light-dark(#fff,#17191c)}`;
    return new Map([
        ["index.html", new Blob([html], { type: "text/html" })],
        ["explorer.js", new Blob([script], { type: "text/javascript" })],
        ["explorer.css", new Blob([css], { type: "text/css" })],
    ]);
}
