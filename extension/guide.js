if (location.protocol === "chrome-extension:") {
  for (const command of document.querySelectorAll(".command")) {
    const code = command.querySelector("code");
    code.textContent = code.textContent.replace("YOUR_ADDRESS", location.origin);
    const button = document.createElement("button");
    button.textContent = "Copy";
    button.setAttribute("aria-label", "Copy " + (command.querySelector("b")?.textContent ?? "model download command"));
    button.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(code.textContent);
        button.textContent = "Copied";
      } catch {
        const range = document.createRange();
        range.selectNodeContents(code);
        const selection = window.getSelection();
        selection.removeAllRanges();
        selection.addRange(range);
        button.textContent = "Press Ctrl+C or ⌘C";
      }
    });
    command.append(button);
  }
  document.body.classList.add("installed");
}
