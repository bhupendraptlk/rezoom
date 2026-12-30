import { openPdf } from "./resume.js";
import { downloadFile, getResume } from "./store.js";

const title = document.getElementById("title");
const status = document.getElementById("status");
const preview = document.getElementById("preview");
const download = document.getElementById("download");

async function renderPdf(file) {
  const task = await openPdf(file);
  try {
    const pdf = await task.promise;
    for (let number = 1; number <= pdf.numPages; number += 1) {
      const page = await pdf.getPage(number);
      const original = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: Math.min(1.6, 1400 / original.width, 1800 / original.height) });
      const canvas = document.createElement("canvas");
      canvas.className = "sheet";
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      canvas.setAttribute("aria-label", `Page ${number}`);
      await page.render({ canvas, viewport }).promise;
      preview.append(canvas);
      page.cleanup();
    }
  } finally {
    await task.destroy();
  }
}

try {
  const resume = await getResume();
  if (!resume) throw new Error("Upload a resume in the Rezoom side panel to view it here.");
  title.textContent = resume.file.name;
  document.title = resume.file.name;
  download.disabled = false;
  download.addEventListener("click", () => downloadFile(resume.file));
  if (resume.format === "docx") {
    await globalThis.docx.renderAsync(resume.file, preview, null, { renderAltChunks: false });
  } else if (resume.format === "pdf") {
    await renderPdf(resume.file);
  } else {
    const text = document.createElement("pre");
    text.className = "sheet";
    text.textContent = resume.text;
    preview.append(text);
  }
  status.hidden = true;
} catch (error) {
  status.textContent = error.message;
}
