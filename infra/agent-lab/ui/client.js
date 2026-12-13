const $ = (selector) => document.querySelector(selector);
const base = "/.cms/agent-lab/api/";
export function error(message) {
    $("#error").textContent = message;
    $("#error").hidden = false;
    setTimeout(() => {
        $("#error").hidden = true;
    }, 8000);
}
export async function api(path, body) {
    const response = await fetch(base + path, {
        method: body === undefined ? "GET" : "POST",
        credentials: "same-origin",
        headers: body === undefined ? {} : { "content-type": "application/json" },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const value = await response.json();
    if (!response.ok) {
        if (response.status === 401) {
            $("#login").hidden = false;
            $("#application").hidden = true;
        }
        throw new Error(value.error ?? `Request failed (${response.status})`);
    }
    return value;
}

export function mountAuthentication(refresh) {
    $("#login-form").onsubmit = async (event) => {
        event.preventDefault();
        try {
            const response = await fetch("/.cms/call/ulvia/cms.access/login-password", {
                method: "POST",
                credentials: "same-origin",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({ email: $("#email").value, password: $("#password").value }),
            });
            $("#password").value = "";
            if (!response.ok) {
                throw new Error("Sign-in failed");
            }
            await refresh();
        } catch (reason) {
            error(reason.message);
        }
    };
    $("#logout").onclick = async () => {
        await fetch("/.cms/call/ulvia/cms.access/logout", {
            method: "POST",
            credentials: "same-origin",
            headers: { "content-type": "application/json" },
            body: "{}",
        });
        location.reload();
    };
}
