/** Small DOM-only formatter. Message text never becomes executable HTML or an active attachment. */
function inline(element, text) {
    const pattern = /(`[^`\n]{1,256}`|\*\*[^*\n]{1,256}\*\*)/gu;
    let offset = 0;
    for (const match of text.matchAll(pattern)) {
        element.append(document.createTextNode(text.slice(offset, match.index)));
        const token = match[0],
            code = token.startsWith("`");
        const child = document.createElement(code ? "code" : "strong");
        child.textContent = token.slice(code ? 1 : 2, code ? -1 : -2);
        element.append(child);
        offset = match.index + token.length;
    }
    element.append(document.createTextNode(text.slice(offset)));
}
export function messageContent(text) {
    const fragment = document.createDocumentFragment(),
        lines = text.split("\n");
    let paragraph = [],
        list,
        fence,
        code = [];
    const flush = () => {
        if (paragraph.length) {
            const element = document.createElement("p");
            inline(element, paragraph.join("\n"));
            fragment.append(element);
            paragraph = [];
        }
        list = undefined;
    };
    for (const line of lines) {
        if (line.trimStart().startsWith("```")) {
            if (fence) {
                fence.textContent = code.join("\n");
                fence = undefined;
                code = [];
            } else {
                flush();
                const pre = document.createElement("pre");
                fence = document.createElement("code");
                pre.append(fence);
                fragment.append(pre);
            }
            continue;
        }
        if (fence) {
            code.push(line);
            continue;
        }
        if (!line.trim()) {
            flush();
            continue;
        }
        const heading = /^#{1,4}\s+(.+)$/u.exec(line),
            bullet = /^(?:[-*]|\d+\.)\s+(.+)$/u.exec(line);
        if (heading) {
            flush();
            const element = document.createElement("h3");
            inline(element, heading[1]);
            fragment.append(element);
        } else if (bullet) {
            if (!list) {
                flush();
                list = document.createElement(/^\d/u.test(line) ? "ol" : "ul");
                fragment.append(list);
            }
            const item = document.createElement("li");
            inline(item, bullet[1]);
            list.append(item);
        } else {
            if (list) {
                flush();
            }
            paragraph.push(line);
        }
    }
    if (fence) {
        fence.textContent = code.join("\n");
    }
    flush();
    return fragment;
}
