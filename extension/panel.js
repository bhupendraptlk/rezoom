import { exportPdf, MAX_PDF_PAGES } from "./pdf-export.js";
import { estimateTime, recordTime, timingLabel } from "./timing.js";
import { activeJob, sameJob } from "./job.js";
import { fillReferral, setupReferrals } from "./referral-panel.js";
import { checkModel, confirmedSkillEdits, equivalentWording, installedModels, matchResume, reassessResume, suggestEdits } from "./ollama.js";
import { connectProvider, providerPermission, providers } from "./providers.js";
import { editableResume, extractPdf, inspectResume } from "./resume.js";
import { downloadFile, getResume, removeResume, saveResume } from "./store.js";

const $ = (id) => document.getElementById(id);
const windowId = (await chrome.windows.getCurrent()).id;
let activeTabId;
let resume;
let model;
let result;
let generated;
let task;
let loadingModels = false;
let initialized = false;
let timer;

setupReferrals(windowId, () => result && { ...result, resumeText: resume.text });

function stopTiming() {
  clearInterval(timer);
  $("eta").hidden = true;
}

async function timed(stage, operation) {
  const selectedModel = typeof model === "string" ? model : `${model.provider}:${model.model}`;
  const estimate = await estimateTime(selectedModel, stage).catch(() => stage === "match" ? 45 : 30);
  const start = performance.now();
  const seconds = () => (performance.now() - start) / 1000;
  const tick = () => {
    $("eta").textContent = timingLabel(estimate, seconds());
    $("eta").hidden = false;
  };
  tick();
  timer = setInterval(tick, 1000);
  try {
    const value = await operation();
    void recordTime(selectedModel, stage, seconds()).catch(() => {});
    return value;
  } finally {
    stopTiming();
  }
}


function feedback(message = "", kind = "info") {
  $("feedback").textContent = message;
  $("feedback").dataset.kind = kind;
  $("feedback").hidden = !message;
}

function requirementList(items) {
  if (!items.length) {
    const empty = document.createElement("p");
    empty.className = "muted";
    empty.textContent = "No explicit skills were identified.";
    return empty;
  }
  const list = document.createElement("ul");
  list.className = "requirement-list";
  for (const item of items) {
    const row = document.createElement("li");
    row.className = "requirement";
    row.dataset.matched = String(item.matched);
    const name = document.createElement("strong");
    const qualifier = item.group !== undefined ? (item.required ? " (alternative)" : " (preferred alternative)")
      : item.required ? "" : " (preferred)";
    name.textContent = item.name + qualifier;
    const state = document.createElement("span");
    state.textContent = item.matched ? "✓ Matched" : "× Missing";
    row.append(name, state);
    if (item.evidence) {
      const quote = document.createElement("small");
      quote.textContent = `“${item.evidence}”`;
      row.append(quote);
    }
    list.append(row);
  }
  return list;
}

function render() {
  const available = initialized && Boolean(resume && model && !task && !loadingModels);
  $("view").disabled = !initialized || task?.type === "upload";
  $("filename").textContent = resume?.file.name || "Upload a resume";
  $("filename").title = resume?.file.name || "";
  $("file-detail").textContent = resume ? `${resume.format.toUpperCase()} · Open in new tab` : "Word, PDF or plain text";
  $("edit").hidden = !resume;
  $("remove").hidden = !resume;
  $("remove").disabled = $("edit").disabled = Boolean(task);
  $("provider").disabled = !initialized || loadingModels || Boolean(task);
  $("connect").disabled = $("disconnect").disabled = loadingModels || Boolean(task);
  $("cloud-model").disabled = $("api-key").disabled = loadingModels || Boolean(task);
  $("cloud-model").readOnly = Boolean(model);
  $("cloud-notice").hidden = !model?.provider;
  if (model?.provider) {
    $("cloud-notice").textContent = `Matching and tailoring send text to ${providers[model.provider].label} · ${model.model}`;
  }
  $("refresh").disabled = loadingModels || Boolean(task);
  $("model").disabled = loadingModels || Boolean(task) || !$("model").value;
  $("match").disabled = !available;
  $("generate").disabled = !available;
  $("experience").disabled = Boolean(task);
  const pdf = resume?.format === "pdf";
  const pages = $("page-count");
  $("page-options").hidden = !pdf;
  pages.disabled = Boolean(task);
  if (pages.dataset.revision !== resume?.revision) {
    pages.dataset.revision = resume?.revision ?? "";
    if (pdf) {
      pages.replaceChildren();
      for (let count = 1; count <= MAX_PDF_PAGES; count++) {
        const label = `${count} page${count === 1 ? "" : "s"}`;
        pages.add(new Option(count === resume.pageCount ? `Original (${label})` : label, count));
      }
      pages.value = Math.min(resume.pageCount, MAX_PDF_PAGES);
    }
  }
  $("tailor-info").textContent = pdf
    ? Number(pages.value) === resume.pageCount
      ? "Edits can use spare line space while keeping the original PDF layout."
      : "Changing the page count reflows the text into a new layout. Fonts, links and styling may change."
    : "Surface job skills your experience already supports.";

  const onJob = result?.job.tabId === activeTabId && Boolean(result);
  $("results").hidden = !onJob;
  $("job-name").textContent = onJob ? result.job.title : "Check the posting in your active tab.";
  $("job-source").textContent = onJob ? result.job.source : "Open a posting and click the toolbar icon on that tab.";
  const output = onJob && generated?.result === result ? generated : null;
  $("download").disabled = !output || Boolean(task);
  $("changes").hidden = !output;

  if (onJob) {
    const { verdict, matchPercent, skills, other } = output?.assessment ?? result.assessment;
    $("verdict-label").textContent = output ? "Tailored resume verdict" : "Uploaded resume verdict";
    $("verdict").textContent = output ? `${matchPercent}% Match` : verdict;
    $("verdict-card").dataset.tone = output
      ? (matchPercent >= 80 ? "exact" : matchPercent > 60 ? "yellow" : "miss")
      : { "Exact Match": "exact", "Matches": "partial", "Does not match": "miss" }[verdict];
    $("coverage").textContent = skills.length ? `${skills.filter((item) => item.matched).length} of ${skills.length} skills` : "";
    $("skills").replaceChildren(requirementList(skills));
    $("other").hidden = !other.length;
    $("requirements").replaceChildren(requirementList(other));
  }
  if (output) {
    $("change-summary").textContent = `Review ${output.applied.length} ${output.applied.length === 1 ? "edit" : "edits"}`;
    $("change-list").replaceChildren(...output.applied.map(({ original, replacement, skill }) => {
      const item = document.createElement("li");
      const before = document.createElement("del");
      const after = document.createElement("ins");
      const source = document.createElement("small");
      before.textContent = original;
      after.textContent = replacement;
      source.textContent = `Job skill: ${skill}`;
      item.append(before, " → ", after, document.createElement("br"), source);
      return item;
    }));
  }
}

async function refreshModels() {
  if (loadingModels || task) return;
  loadingModels = true;
  $("connection").dataset.state = "checking";
  $("connection-text").textContent = "Checking";
  render();
  try {
    const models = await installedModels();
    const { preferredModel } = await chrome.storage.local.get("preferredModel");
    const selected = models.includes(preferredModel) ? preferredModel : models[0];
    $("model").replaceChildren(...(models.length ? models : [""]).map((name) =>
      new Option(name || "No local models", name, false, name === selected)));
    if (selected) await checkModel(selected);
    model = selected;
    $("connection").dataset.state = models.length ? "online" : "offline";
    $("connection-text").textContent = models.length ? "Ollama ready" : "No model";
    $("connection-help").textContent = models.length
      ? "Use downloaded weights and disable Ollama cloud features for local processing."
      : "Pull a local model with Ollama and refresh this list.";
    if (!models.length) $("connection").open = true;
  } catch (error) {
    model = undefined;
    $("model").replaceChildren(new Option("Unavailable", ""));
    $("connection").dataset.state = "offline";
    $("connection-text").textContent = "Ollama offline";
    $("connection-help").textContent = `${error.message} Allow the origin below if access is denied.`;
    $("connection").open = true;
  } finally {
    if (result && result.model !== model) {
      result = undefined;
      generated = undefined;
    }
    loadingModels = false;
    render();
  }
}

function showProvider(provider, connection) {
  const cloud = providers[provider];
  $("provider").value = provider;
  $("local-settings").hidden = Boolean(cloud);
  $("cloud-settings").hidden = !cloud;
  $("api-key").value = "";
  $("origin").hidden = Boolean(cloud);
  $("connection-help").textContent = "";
  model = connection && { provider, model: connection.model };
  result = generated = undefined;
  feedback();
  if (!cloud) {
    $("privacy-status").textContent = "Matching and tailoring use Ollama on this device.";
    return refreshModels();
  }
  $("cloud-model").value = connection?.model ?? cloud.model;
  $("key-label").textContent = `${cloud.label} API key`;
  $("disclosure").textContent = `Check match and Generate resume send job and resume text, including personal details, to ${cloud.label}. Tailoring may also send experience you enter. API charges and provider data policies apply.`;
  $("privacy-status").textContent = connection ? "Your original file is stored in this Chrome profile."
    : "Connect a provider to use matching and tailoring.";
  $("connection-text").textContent = cloud.label.split(" ")[0];
  $("connection").dataset.state = connection ? "online" : "offline";
  $("pairing").hidden = Boolean(connection);
  $("disconnect").hidden = !connection;
  if (!connection) $("connection").open = true;
  render();
}

async function changeProvider(provider) {
  loadingModels = true;
  render();
  try {
    const previous = model?.provider;
    await chrome.storage.session.remove("connection");
    if (previous) await chrome.permissions.remove(providerPermission(previous));
    await chrome.storage.local.set({ preferredProvider: provider });
    loadingModels = false;
    showProvider(provider);
  } catch (error) {
    loadingModels = false;
    $("provider").value = model?.provider || "ollama";
    feedback(error.message, "error");
    render();
  }
}

async function connect(event) {
  event.preventDefault();
  if (loadingModels || task || model) return;
  const connection = {
    provider: $("provider").value,
    model: $("cloud-model").value.trim(),
    key: $("api-key").value.trim(),
  };
  loadingModels = true;
  $("connection-help").textContent = "Requesting access to the provider…";
  render();
  try {
    await connectProvider(connection);
    showProvider(connection.provider, connection);
    $("connection-help").textContent = "Key saved for this session. The first match checks API access.";
    $("connection").open = false;
  } catch (error) {
    $("connection-help").textContent = error.message;
  } finally {
    loadingModels = false;
    render();
  }
}

async function upload(file) {
  if (!file || task) return;
  task = { type: "upload" };
  feedback("Reading your resume…");
  render();
  try {
    const replacement = await inspectResume(file);
    await saveResume(replacement);
    resume = replacement;
    result = undefined;
    generated = undefined;
    feedback("Resume saved.");
  } catch (error) {
    feedback(error.name === "PasswordException" ? "Upload a PDF that can be opened without a password." : error.message, "error");
  } finally {
    task = undefined;
    render();
  }
}

async function analyze(generate) {
  if (!resume || !model || task || loadingModels) return;
  const current = { type: "analyze", controller: new AbortController(), tabId: activeTabId };
  const { signal } = current.controller;
  const experience = generate ? $("experience").value.trim() : "";
  task = current;
  feedback("Reading the active job page…");
  render();
  try {
    const job = await activeJob(windowId);
    current.tabId = job.tabId;
    signal.throwIfAborted();
    if (!generate || !result || result.revision !== resume.revision ||
        result.model !== model || !sameJob(result.job, job)) {
      result = undefined;
      generated = undefined;
      feedback(`Matching skills with ${typeof model === "string" ? "Ollama" : providers[model.provider].label}…`);
      render();
      const assessment = await timed("match", () => matchResume(model, job, resume, signal));
      signal.throwIfAborted();
      result = { job, assessment, model, revision: resume.revision };
      fillReferral(job, assessment, resume.text);
      render();
    }

    if (!generate) {
      feedback();
      return;
    }
    generated = undefined;
    feedback("Looking for evidence-backed wording edits…");
    render();
    const { applied, output, text, reason, issue } = await timed("generate", async () => {
      const pageCount = Number($("page-count").value);
      const editable = await editableResume(resume, pageCount);
      const equivalents = resume.format === "pdf" ? equivalentWording(job, resume.text, editable.blocks) : [];
      const options = {
        preservePdfLayout: resume.format === "pdf" && pageCount === resume.pageCount,
        sourceText: resume.text, equivalents, experience,
      };
      const suggestions = await suggestEdits(model, job, editable.blocks, result.assessment, signal, options);
      signal.throwIfAborted();
      const missing = new Set(result.assessment.skills.filter(({ matched }) => !matched)
        .map(({ name }) => name.toLowerCase()));
      const confirmed = resume.format === "pdf" ? confirmedSkillEdits(experience, result.assessment, editable.blocks) : [];
      const candidates = [...confirmed, ...suggestions.edits, ...equivalents].sort((a, b) =>
        Number(missing.has(b.skill.toLowerCase())) - Number(missing.has(a.skill.toLowerCase())));
      const issues = suggestions.issues ?? [];
      if (!candidates.length && !issues.length) {
        return { applied: [], reason: suggestions.reason };
      }
      let draft = await editable.apply(candidates);
      const covered = new Set(draft.applied.map(({ skill }) => skill.toLowerCase()));
      const unplaced = candidates.filter(({ skill }) => !covered.has(skill.toLowerCase()));
      const invalid = issues.filter(({ skill }) => !covered.has(skill.toLowerCase()));
      // Word applies edits in place, so retry a Word draft only if no edit was written.
      if ((!options.preservePdfLayout && draft.applied.length) || (!unplaced.length && !invalid.length)) {
        return draft;
      }
      signal.throwIfAborted();
      feedback(!unplaced.length
        ? "Checking the proposed wording against the original resume…"
        : "Trying wording that fits the original formatting…");
      const remaining = { ...result.assessment,
        skills: result.assessment.skills.filter(({ name }) => !covered.has(name.toLowerCase())) };
      let retry;
      try {
        retry = await suggestEdits(model, job, editable.blocks, remaining, signal, {
          ...options, equivalents: equivalents.filter(({ skill }) => !covered.has(skill.toLowerCase())),
          rejected: [...unplaced, ...invalid], retryFor: unplaced.length ? "layout" : "wording",
        });
      } catch (error) {
        if (signal.aborted || !draft.applied.length) throw error;
        return draft;
      }
      signal.throwIfAborted();
      if (retry.edits.length) draft = await editable.apply([...draft.applied, ...retry.edits]);
      return { ...draft, reason: unplaced.length || retry.edits.length ? "formatting" : "invalid-suggestions",
        issue: retry.issues?.[0]?.issue ?? invalid[0]?.issue };
    });
    signal.throwIfAborted();
    if (output && applied.length) {
      const outputText = resume.format === "pdf" ? await extractPdf(output) : text;
      signal.throwIfAborted();
      const normalized = (value) => value.normalize("NFKC").replace(/\s+/g, " ").trim();
      if (normalized(outputText) === normalized(resume.text)) {
        feedback("The exported copy contains the original wording. No tailored download was created.", "error");
        return;
      }
      const assessment = reassessResume(result.assessment, outputText);
      generated = { result, assessment, applied, output, text: outputText, format: resume.format,
        reflowed: resume.format === "pdf" && Number($("page-count").value) !== resume.pageCount,
        basename: resume.file.name.replace(/\.[^.]+$/, "") + "-tailored" };
      feedback(assessment.verdict === "Exact Match" ? "Tailored copy ready to download."
        : "Tailored copy ready. Review the remaining gaps in the verdict below.");
    } else {
      const messages = {
        "no-skills": "The posting check found no specific skills to tailor for.",
        "already-worded": "Your resume already uses all the job skill terms found in this check.",
        "no-evidence": "The model found no resume experience it could confidently rephrase for the remaining job skills.",
        "invalid-suggestions": issue ? `The revised suggestions still could not be applied. ${issue}`
          : "The revised suggestions could not be applied to the original text.",
        formatting: resume.format === "pdf"
          ? "The edits could not fit the available line space or use the embedded font. Try a different page count or upload a Word source."
          : "The proposed wording crossed Word formatting boundaries. The original formatting was preserved.",
      };
      feedback(messages[reason]);
    }
  } catch (error) {
    if (!signal.aborted) feedback(error.message, "error");
  } finally {
    task = undefined;
    render();
  }
}

$("origin").textContent = location.origin;
for (const [id, { label }] of Object.entries(providers)) {
  $("provider").add(new Option(label, id));
}
$("provider").addEventListener("change", () => changeProvider($("provider").value));
$("cloud-settings").addEventListener("submit", connect);
$("disconnect").addEventListener("click", () => changeProvider($("provider").value));
$("refresh").addEventListener("click", refreshModels);
$("model").addEventListener("change", async () => {
  model = $("model").value;
  result = undefined;
  generated = undefined;
  feedback();
  render();
  try {
    await chrome.storage.local.set({ preferredModel: model });
    await refreshModels();
  }
  catch (error) { feedback(error.message, "error"); }
});
$("view").addEventListener("click", async () => {
  if (!resume) {
    $("upload").click();
    return;
  }
  try { await chrome.tabs.create({ windowId, url: chrome.runtime.getURL("viewer.html") }); }
  catch (error) { feedback(error.message, "error"); }
});
$("edit").addEventListener("click", () => $("upload").click());
$("remove").addEventListener("click", async () => {
  if (task || !resume || !confirm("Remove the saved resume and clear this panel’s results?")) return;
  task = { type: "upload" };
  render();
  try {
    await removeResume();
    resume = result = generated = undefined;
    $("experience").value = "";
    $("highlight").value = "";
    $("drafts").replaceChildren();
    feedback("Resume removed.");
  } catch (error) {
    feedback(error.message, "error");
  } finally {
    task = undefined;
    render();
  }
});
$("upload").addEventListener("change", () => {
  const file = $("upload").files[0];
  $("upload").value = "";
  void upload(file);
});
$("match").addEventListener("click", () => analyze(false));
$("generate").addEventListener("click", () => analyze(true));
$("page-count").addEventListener("change", () => {
  generated = undefined;
  feedback();
  render();
});
$("download").addEventListener("click", () => {
  if ($("download").disabled || !generated) return;
  $("export-format").replaceChildren(
    ...[["pdf", "PDF"], ["txt", "Plain text (.txt)"], ...(generated.format === "docx" ? [["docx", "Word (.docx)"]] : [])]
      .map(([value, label]) => new Option(label, value))
  );
  $("export-format").value = generated.format;
  $("export-error").textContent = "";
  $("export-note").textContent = generated.format === "pdf" && !generated.reflowed
    ? "PDF keeps the uploaded file’s page layout."
    : "PDF export uses a searchable text layout.";
  $("export-dialog").showModal();
});

$("export-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (event.submitter?.value === "cancel") {
    $("export-dialog").close();
    return;
  }
  if (!generated || $("download").disabled) {
    $("export-dialog").close();
    return;
  }
  const snapshot = generated;
  const format = $("export-format").value;
  $("export-confirm").disabled = true;
  $("export-error").textContent = "";
  try {
    let file;
    if (format === "pdf" && snapshot.format !== "pdf") {
      file = await exportPdf(snapshot.text);
    } else if (format === "txt") {
      file = new Blob([snapshot.text], { type: "text/plain;charset=utf-8" });
    } else {
      file = snapshot.output;
    }
    if ($("export-dialog").open && generated === snapshot && !$("download").disabled) {
      downloadFile(file, `${snapshot.basename}.${format}`);
      $("export-dialog").close();
    }
  } catch (error) {
    $("export-error").textContent = error.message;
  } finally {
    $("export-confirm").disabled = false;
  }
});

chrome.tabs.onActivated.addListener((event) => {
  if (event.windowId !== windowId) return;
  activeTabId = event.tabId;
  if (!task) feedback();
  render();
});
chrome.tabs.onUpdated.addListener((tabId, change) => {
  if (!change.url && change.status !== "loading") return;
  const wasResult = result?.job.tabId === tabId;
  if (wasResult) {
    result = undefined;
    generated = undefined;
  }
  if (task?.type === "analyze" && task.tabId === tabId) {
    task.controller.abort();
    if (tabId === activeTabId) feedback("The job page changed. Check the new posting.");
  } else if (wasResult && tabId === activeTabId) {
    feedback();
  }
  render();
});
chrome.tabs.onRemoved.addListener((tabId) => {
  if (result?.job.tabId === tabId) {
    result = undefined;
    generated = undefined;
  }
  if (task?.type === "analyze" && task.tabId === tabId) {
    task.controller.abort();
    feedback();
  }
  render();
});
try {
  const [stored, [tab], { preferredProvider }, { connection }] = await Promise.all([
    getResume(), chrome.tabs.query({ active: true, windowId }),
    chrome.storage.local.get("preferredProvider"), chrome.storage.session.get("connection"),
  ]);
  resume = stored?.format === "pdf" && !stored.pageCount ? await inspectResume(stored.file) : stored;
  activeTabId = tab?.id;
  initialized = true;
  const provider = Object.hasOwn(providers, preferredProvider) ? preferredProvider : "ollama";
  const connected = connection?.provider === provider && connection.key &&
    await chrome.permissions.contains(providerPermission(provider));
  showProvider(provider, connected ? connection : undefined);
} catch (error) {
  feedback(error.message, "error");
}
render();
