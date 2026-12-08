export type ConnectionForm = { mode: "token"; token: string } | { mode: "password"; email: string; password: string };

export function connectionForm(form: URLSearchParams, session: string): ConnectionForm {
    const mode = form.get("mode");
    const fields = mode === "password" ? ["session", "mode", "email", "password"] : ["session", "mode", "token"];
    if (
        !["password", "token"].includes(mode ?? "") ||
        form.get("session") !== session ||
        fields.some((key) => form.getAll(key).length > 1) ||
        [...form.keys()].some((key) => !fields.includes(key))
    ) {
        throw new Error("Invalid connection form");
    }
    return mode === "password"
        ? { mode, email: form.get("email")?.trim() ?? "", password: form.get("password") ?? "" }
        : { mode: "token", token: form.get("token")?.trim() ?? "" };
}
