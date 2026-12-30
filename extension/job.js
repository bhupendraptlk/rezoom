// Chrome serializes this function into the active tab's isolated world.
export function readJob() {
  const normalize = (value) => value.replace(/\u00a0/g, " ").replace(/\n{3,}/g, "\n\n").trim();
  const visible = (element) => element.getClientRects().length > 0 &&
    getComputedStyle(element).visibility === "visible";
  const textFrom = (element) => normalize(element.innerText || "");
  const records = [];
  function collect(value) {
    if (!value || typeof value !== "object") return;
    const types = [value["@type"]].flat();
    if (types.some((type) => /(?:^|[/#])JobPosting$/.test(type))) records.push(value);
    for (const child of Object.values(value)) {
      if (typeof child === "object") collect(child);
    }
  }

  for (const script of document.querySelectorAll('script[type="application/ld+json"]')) {
    try { collect(JSON.parse(script.textContent)); } catch { /* Some sites publish invalid JSON-LD. */ }
  }
  const record = records.length === 1 ? records[0] : null;
  const employer = record?.hiringOrganization;
  const company = typeof employer === "string" ? employer : employer?.name;
  const selection = normalize(window.getSelection()?.toString() || "");
  if (selection.length >= 60) {
    return { url: location.href, title: document.title, role: record?.title, company, description: selection, source: "Selected text" };
  }
  const plainText = (html) => {
    const template = document.createElement("template");
    template.innerHTML = html;
    for (const ignored of template.content.querySelectorAll("style,script,template")) ignored.remove();
    for (const block of template.content.querySelectorAll("p,br,li,div,h2,h3,h4")) block.append("\n");
    return normalize(template.content.textContent || "");
  };
  if (record) {
    const description = ["description", "responsibilities", "qualifications", "skills", "experienceRequirements", "educationRequirements"]
      .flatMap((key) => [record[key]].flat())
      .map((value) => typeof value === "string" ? value : value?.description)
      .filter((value) => typeof value === "string")
      .map(plainText).filter(Boolean).join("\n\n");
    if (description.length >= 60) {
      return { url: location.href, title: record.title || document.title, company, description, source: "Job posting data" };
    }
  }

  const selectors = [
    "#jobDescriptionText", "#job-details", "#content .job__description", ".job__description",
    '[data-testid="job-description"]', '[data-automation-id="jobPostingDescription"]',
    '[itemprop="description"]', "#job-description", ".job-description",
  ];
  const heading = [...document.querySelectorAll("h1")].find(visible);
  for (const selector of selectors) {
    const candidates = [...document.querySelectorAll(selector)].filter(visible);
    if (candidates.length === 1 && textFrom(candidates[0]).length >= 60) {
      return { url: location.href, title: heading?.innerText || document.title, role: record?.title, company, description: textFrom(candidates[0]), source: "Job description" };
    }
  }

  const main = [...document.querySelectorAll("main,[role=main],article")].find(visible) || document.body;
  return { url: location.href, title: heading?.innerText || document.title, role: record?.title, company, description: main ? textFrom(main) : "", source: "Visible page" };
}

export async function activeJob(windowId) {
  const [tab] = await chrome.tabs.query({ active: true, windowId });
  if (!tab?.id) throw new Error("Open a job posting in Chrome first.");
  let job;
  try {
    [{ result: job }] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: readJob });
  } catch {
    throw new Error("Open a job posting and click the Rezoom toolbar icon on that tab to grant access.");
  }
  if (!job || job.description.length < 60) {
    throw new Error("There is too little job text on this page. Expand the posting or select its description, then try again.");
  }
  if (job.description.length > 18_000) {
    throw new Error("Select the job description on the page, then try again. The captured page is too long.");
  }
  return { ...job, title: String(job.title).slice(0, 200), tabId: tab.id };
}

export function sameJob(a, b) {
  return a?.tabId === b?.tabId && a?.url === b?.url && a?.description === b?.description;
}
