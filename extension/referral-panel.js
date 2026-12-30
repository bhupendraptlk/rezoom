import { activeJob, sameJob } from "./job.js";
import { directSkillMatch } from "./ollama.js";
import { referralDrafts } from "./referral.js";

const $ = (id) => document.getElementById(id);
const form = $("referral-form");
const status = $("referral-status");
const drafts = $("drafts");
let posting;
let batch = 0;

function resetDrafts() {
  drafts.replaceChildren();
  status.textContent = "";
  $("write-messages").textContent = "Generate messages";
  batch = 0;
}

export function fillReferral(job, assessment, resumeText, refresh = false) {
  if (refresh || !sameJob(posting, job)) {
    $("role").value = String(job.role || job.title).replace(/\s+/g, " ").trim().slice(0, 100);
    $("company").value = typeof job.company === "string" ? job.company.trim().slice(0, 60) : "";
    $("highlight").value = "";
    posting = job;
    resetDrafts();
  }
  if (!assessment || $("highlight").value) return;
  const lines = resumeText.split(/\r?\n/);
  const skills = assessment.skills
    .filter(({ matched, name }) => matched && name.length <= 24 && directSkillMatch(name, lines).evidence)
    .slice(0, 2).map(({ name }) => name);
  if (skills.length) {
    $("highlight").value = `I’ve worked with ${skills.join(" and ")}.`;
    resetDrafts();
  }
}

export function setupReferrals(windowId, currentResult) {
  $("use-posting").addEventListener("click", async () => {
    const button = $("use-posting");
    button.disabled = true;
    try {
      const job = await activeJob(windowId);
      const result = currentResult();
      const match = sameJob(result?.job, job) ? result : undefined;
      fillReferral(job, match?.assessment, match?.resumeText, true);
      status.textContent = $("company").value ? "Check the title and company before generating." : "Enter the company name.";
    } catch (error) {
      status.textContent = error.message;
    } finally {
      button.disabled = false;
    }
  });
  form.addEventListener("input", resetDrafts);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const value = (id) => $(id).value.trim();
    const role = value("role");
    const company = value("company");
    if (!role || !company) {
      status.textContent = "Enter the job title and company.";
      return;
    }
    const options = {
      role, company, name: value("first-name"), highlight: value("highlight"),
      recipient: value("recipient"), relationship: value("relationship"),
    };
    const messages = referralDrafts(options, batch++);
    drafts.replaceChildren(...messages.map(({ invite, message }, index) => {
      const card = document.createElement("section");
      const heading = document.createElement("h3");
      heading.textContent = `Option ${index + 1}`;
      card.append(heading);
      if (invite) card.append(draft("Invitation", invite));
      card.append(draft(invite ? "After acceptance · Attach resume" : "Attach resume", message));
      return card;
    }));
    $("write-messages").textContent = "Generate more";
    status.textContent = options.name ? "Choose a message to copy." : "Replace [Name] before sending.";
  });
}

function draft(label, message) {
  const block = document.createElement("div");
  const title = document.createElement("strong");
  title.textContent = label;
  const text = document.createElement("p");
  text.textContent = message;
  const copy = document.createElement("button");
  copy.className = "secondary";
  copy.textContent = "Copy";
  copy.setAttribute("aria-label", `Copy ${label.toLowerCase()}`);
  copy.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(message);
      copy.textContent = "Copied";
      setTimeout(() => { copy.textContent = "Copy"; }, 1800);
    } catch {
      window.getSelection().selectAllChildren(text);
      copy.textContent = "Press ⌘C or Ctrl+C";
    }
  });
  block.append(title, text, copy);
  return block;
}
