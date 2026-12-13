const $ = (selector) => document.querySelector(selector);
export function renderScope(pages, conversation) {
    const selection = $("#page").value;
    $("#page").replaceChildren(
        ...pages.map((page) => {
            const option = document.createElement("option");
            option.value = page.id;
            option.textContent = page.title;
            return option;
        }),
    );
    if (selection) {
        $("#page").value = selection;
    }
    const mode = conversation ? (conversation.scope.mode === "instance" ? "instance" : "draft") : $("#mode").value;
    $("#mode").value = mode;
    $("#mode").disabled = !!conversation;
    $("#draft-controls").hidden = mode !== "draft";
    $("#scope-notice").textContent =
        mode === "instance"
            ? "The agent discovers installed capabilities and documentation through the SDK. Calls use your current CMS permissions."
            : "This conversation grants only the selected draft and fields. Other resources and publication are blocked.";
    $("#page").disabled = !!conversation;
    for (const checkbox of document.querySelectorAll("fieldset input")) {
        checkbox.disabled = !!conversation;
        if (conversation && mode === "draft") {
            checkbox.checked = conversation.scope.fields.includes(checkbox.value);
        }
    }
    if (conversation && mode === "draft") {
        $("#page").value = conversation.scope.pageId;
    }
}
