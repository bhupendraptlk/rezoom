import assert from "node:assert/strict";
import test from "node:test";
import { confirmedSkillEdits, directSkillMatch, equivalentWording, matchResume, reassessResume, suggestEdits, validateEdits } from "../extension/ollama.js";
import { editableResume } from "../extension/resume.js";

const job = { description: "Required: Node.js, PostgreSQL, and REST APIs. Preferred: Kubernetes." };

function mockMatch(t, getResponse) {
  return t.mock.method(globalThis, "fetch", async (url, request) => {
    if (url.endsWith("/api/show")) return Response.json({});
    const body = JSON.parse(request.body);
    return Response.json({ message: { content: JSON.stringify(getResponse(body)) } });
  });
}

test("all verdicts keep skill statuses and exact means all stated skills have evidence", async (t) => {
  mockMatch(t, () => ({
    isJobPosting: true, requiredSkills: ["Node.js", "PostgreSQL", "REST APIs"],
    preferredSkills: ["Kubernetes"], qualifications: [], proof: [-1, -1, -1, -1],
  }));
  for (const [verdict, text, statuses] of [
    ["Exact Match", "Used Node.js with PostgreSQL, REST APIs and Kubernetes.", [true, true, true, true]],
    ["Matches", "Used Node.js with PostgreSQL and delivered REST APIs.", [true, true, true, false]],
    ["Does not match", "Built services with Node.js.", [true, false, false, false]],
  ]) {
    const result = await matchResume("fixture", job, { text });
    assert.equal(result.verdict, verdict);
    assert.deepEqual(result.skills.map(({ matched }) => matched), statuses);
  }
});

test("a short posting with duty phrases still matches the technologies named in the resume", async (t) => {
  mockMatch(t, () => ({
    isJobPosting: true, requiredSkills: ["Build Node.js services", "Maintain PostgreSQL databases", "Experience with unit testing"],
    preferredSkills: ["Kubernetes experience"], qualifications: [], proof: [-1, -1, -1, -1],
  }));
  const posting = { description: "Build Node.js services and maintain PostgreSQL databases. Experience with unit testing is essential. Kubernetes experience is a plus." };
  const result = await matchResume("fixture", posting, { text: "Built Node.js APIs backed by PostgreSQL." });
  assert.deepEqual(result.skills.map(item => item.name), ["Node.js", "PostgreSQL", "unit testing", "Kubernetes"]);
  assert.equal(result.verdict, "Matches");
});

test("the tailored verdict uses the exported words and keeps the original checklist", async (t) => {
  const fetch = mockMatch(t, () => ({
    isJobPosting: true, requiredSkills: ["Node.js", "PostgreSQL", "REST APIs"],
    preferredSkills: ["Kubernetes"], qualifications: [], proof: [-1, -1, -1, -1],
  }));
  const original = "Developed Node.js services with PostgreSQL and REST APIs.";
  const checked = await matchResume("fixture", job, { text: original });
  assert.equal(reassessResume(checked, original).verdict, "Matches");
  assert.equal(reassessResume(checked, original + "\nDeployed services to Kubernetes.").verdict, "Exact Match");
  assert.equal(reassessResume(checked, original + "\nNo experience with Kubernetes.").verdict, "Matches");
  assert.equal(checked.verdict, "Matches");
  assert.equal(fetch.mock.callCount(), 2);
});

test("a model cannot use a requirement absent from the posting or cite a nonexistent resume line", async (t) => {
  let isJobPosting = true;
  mockMatch(t, () => ({
    isJobPosting, requiredSkills: ["Angular", "PostgreSQL"], preferredSkills: [], qualifications: [], proof: [0, 99],
  }));
  const resume = { text: "Used Angular for the dashboard." };
  const result = await matchResume("fixture", job, resume);
  assert.deepEqual(result.skills.map(({ name, matched }) => [name, matched]), [["PostgreSQL", false]]);
  isJobPosting = false;
  await assert.rejects(matchResume("fixture", job, resume), /single job posting/);
});

test("specific technologies cannot borrow evidence from related experience or profile URLs", () => {
  const lines = [
    "github.com/candidate",
    "Built a Node.js service and tested it with Jest.",
    "Maintained containers for shipping logistics.",
    "Cloud tools — Docker, Git, GitHub, Amazon S3.",
    "Built reusable engineering tooling.",
    "I have no experience with Golang.",
  ];
  for (const skill of ["Golang", "GitHub Actions workflows", "CI/CD pipelines", "GitHub integrations"]) {
    assert.deepEqual(directSkillMatch(skill, lines), { evidence: "", strict: true });
  }
  assert.equal(directSkillMatch("AWS", lines).evidence, lines[3]);
  assert.equal(directSkillMatch("Containerization", lines).evidence, lines[3]);
  assert.equal(directSkillMatch("developer tooling", lines).evidence, lines[4]);
});

test("the compact path scores alternative languages once and uses real indexed evidence", async (t) => {
  const posting = { description: "Skills: Node.js or Golang. CI/CD pipelines preferred. A Bachelor's degree in Computer Science is required." };
  const resume = { text: "Architected a Node.js microservice.\nB.Tech. in Computer Science and Engineering." };
  const fetch = mockMatch(t, (body) => {
    const input = JSON.parse(body.messages[1].content);
    assert.deepEqual(input.resume, [[0, "Architected a Node.js microservice."], [1, "B.Tech. in Computer Science and Engineering."]]);
    assert.equal(body.options.num_predict, 950);
    assert.equal(body.options.num_ctx, 4096);
    return {
      isJobPosting: true, requiredSkills: ["Node.js", "Golang"], preferredSkills: ["CI/CD pipelines"],
      qualifications: ["Bachelor's degree in Computer Science"], proof: [0, 0, 0, 1],
    };
  });
  const result = await matchResume("fixture", posting, resume);
  assert.equal(result.verdict, "Matches");
  assert.deepEqual(result.skills.map(({ name, matched }) => [name, matched]),
    [["Node.js", true], ["Golang", false], ["CI/CD pipelines", false]]);
  assert.equal(result.skills[0].group, 0);
  assert.equal(result.skills[1].group, 0);
  assert.equal(result.other[0].evidence, "B.Tech. in Computer Science and Engineering.");
  assert.equal(fetch.mock.callCount(), 2);
});

test("qualification evidence uses dated roles and the degree, without trusting a misaligned proof list", async (t) => {
  mockMatch(t, () => ({
    isJobPosting: true, requiredSkills: ["Node.js"], preferredSkills: [],
    qualifications: ["2–4 years of software engineering experience", "Bachelor's degree in Computer Science"],
    proof: [0, 0, 0, 0],
  }));
  const job = { description: "Node.js. 2–4 years of software engineering experience. Bachelor's degree in Computer Science." };
  const earlier = "Frontend Developer Intern Jan 2018 – Jan 2020";
  const degree = "B.Tech. in Computer Science and Engineering.";
  const role = "SDE-1 Jul 2021 – Jan 2024";
  const short = await matchResume("fixture", job, {
    text: [earlier, degree, "Software Engineer Jul 2021 – Jul 2022", "Software Engineer Jan 2022 – Jan 2023"].join("\n"),
  });
  assert.equal(short.other[0].matched, false);
  assert.equal(short.other[1].evidence, degree);
  const qualified = await matchResume("fixture", job, { text: [earlier, role, degree].join("\n") });
  assert.equal(qualified.other[0].evidence, role);
});

test("a preferred cloud provider does not make the broader cloud skill optional", async (t) => {
  mockMatch(t, () => ({
    isJobPosting: true, requiredSkills: ["AWS", "CI/CD pipelines"],
    preferredSkills: ["Cloud platforms (AWS preferred)"], qualifications: [], proof: [-1, -1, -1],
  }));
  const result = await matchResume("fixture", {
    description: "Exposure to cloud platforms (AWS preferred). Familiarity with CI/CD pipelines is a strong plus.",
  }, { text: "Cloud tools — Docker and Amazon S3." });
  assert.deepEqual(result.skills.map(({ name, required, matched }) => [name, required, matched]), [
    ["AWS", false, true], ["CI/CD pipelines", false, false], ["Cloud platforms", true, true],
  ]);
});

const edit = {
  id: 1, skill: "unit testing",
  original: "wrote automated tests for individual functions",
  replacement: "handled unit testing for individual functions",
};

test("only relevant, locally evidenced phrase changes are accepted and plain-text format survives", async () => {
  const original = "\uFEFFProjects\r\n  • I wrote automated tests for individual functions.\r\n";
  const editable = await editableResume({ format: "txt", file: new Blob([original]) });
  const edits = validateEdits([edit], editable.blocks, ["unit testing"]);
  const { output } = editable.apply(edits);
  const actual = new TextDecoder("utf-8", { ignoreBOM: true }).decode(await output.arrayBuffer());
  assert.equal(actual, original.replace(edit.original, edit.replacement));
  for (const proposal of [
    { ...edit, id: 999 },
    { ...edit, skill: "Python" },
    { ...edit, replacement: "handled\nunit testing" },
    { ...edit, replacement: "handled unit testing for 90 functions" },
    { ...edit, original: "We use automation" },
  ]) {
    assert.deepEqual(validateEdits([proposal], editable.blocks, ["unit testing"]), []);
  }
});

test("PDF phrases with typographic spacing keep the exact original edit range", () => {
  const block = { id: 1, text: "  Wrote automated\u00a0tests for individual functions.  ", editable: true };
  const [proposal] = validateEdits([{
    ...edit,
    original: " Wrote automated tests for individual functions ",
    replacement: " Used unit testing for individual functions ",
  }], [block], ["unit testing"]);
  assert.equal(proposal.original, "Wrote automated\u00a0tests for individual functions");
  assert.equal(proposal.start, 2);
  assert.equal(proposal.replacement, "Used unit testing for individual functions");
});

test("a wrong line ID is recovered only for a unique whole phrase", () => {
  const unrelated = { id: 2, text: "Unrelated project experience", editable: true };
  const original = { id: 1, text: "Wrote automated tests for individual functions", editable: true };
  assert.equal(validateEdits([{ ...edit, id: 2 }], [unrelated, original], ["unit testing"])[0].id, 1);
  const duplicate = { ...original, id: 3 };
  assert.deepEqual(validateEdits([{ ...edit, id: 2 }], [unrelated, original, duplicate], ["unit testing"]), []);
  assert.deepEqual(validateEdits([{ ...edit, original: "automated test", replacement: "unit testing" }],
    [original], ["unit testing"]), []);
});

test("PDF candidates use glyph width instead of a character ratio and keep same-line alternatives", () => {
  const blocks = [{ id: 4, text: "12 releases", editable: true }];
  const proposal = { id: 4, original: "12 releases", skill: "continuous delivery" };
  const longer = { ...proposal, replacement: "continuous\r\n delivery of 12 releases" };
  const shorter = { ...proposal, replacement: "12 continuous delivery releases" };
  const proposed = [longer, shorter, { ...proposal, replacement: "continuous delivery\n\n12 releases" },
    { ...proposal, replacement: "continuous delivery\n- 12 releases" },
    { ...proposal, replacement: "continuous delivery of 15 releases" }];
  assert.deepEqual(validateEdits(proposed, blocks, ["continuous delivery"]), []);
  const pdf = validateEdits(proposed, blocks, ["continuous delivery"], { preservePdfLayout: true });
  assert.deepEqual(pdf.map(({ replacement }) => replacement),
    ["continuous delivery of 12 releases", "12 continuous delivery releases"]);
});

test("PDF equivalent wording reuses an existing exact phrase without adding unrelated technologies", () => {
  const description = { description: "Experience with developer tooling, GitHub Actions workflows, and Golang." };
  const blocks = [{ id: 11, text: "Built engineering tooling for a Node.js service.", editable: true }];
  const [candidate] = equivalentWording(description, blocks[0].text, blocks);
  assert.deepEqual(candidate, { id: 11, start: 6, original: "engineering tooling",
    replacement: "developer tooling", skill: "developer tooling" });
  assert.deepEqual(equivalentWording(description, blocks[0].text + " developer tooling", blocks), []);
  assert.deepEqual(equivalentWording({ description: "Golang and GitHub Actions" }, blocks[0].text, blocks), []);
});

test("candidate-confirmed skills use available PDF space in the relevant skills row", () => {
  const blocks = [
    { id: 1, text: " — Docker, Git, GitHub", editable: true, canExtend: true },
    { id: 2, text: " — Jest, Sentry, Postman", editable: true, canExtend: true },
  ];
  const assessment = { skills: [{ name: "unit testing", matched: false }, { name: "Kubernetes", matched: false }] };
  const suggestions = confirmedSkillEdits("Unit testing: Wrote Jest tests for APIs.\nKubernetes: No experience with Kubernetes.", assessment, blocks);
  assert.deepEqual(suggestions, [{
    id: 2, start: 1, original: "— Jest, Sentry, Postman",
    replacement: "— Jest, Sentry, Postman, unit testing", skill: "unit testing",
  }]);
  assert.deepEqual(confirmedSkillEdits("I have used Jest.", assessment, blocks), []);
});

test("generation distinguishes existing wording, absent evidence, and rejected edits", async (t) => {
  const model = "fixture";
  const posting = { description: "Experience with unit testing" };
  const blocks = [{ id: 1, text: edit.original, editable: true }];
  const assessment = { skills: [{ name: "unit testing", evidence: edit.original }] };
  let proposals = [];
  const fetch = t.mock.method(globalThis, "fetch", async (url, request) => {
    if (url.endsWith("/api/show")) return Response.json({});
    const data = JSON.parse(JSON.parse(request.body).messages[1].content);
    assert.equal(data.targetSkills[0].resumeEvidence, edit.original);
    return Response.json({ message: { content: JSON.stringify({ edits: proposals }) } });
  });
  assert.equal((await suggestEdits(model, posting, blocks, assessment, undefined, {
    sourceText: "Used unit testing",
  })).reason, "already-worded");
  assert.equal(fetch.mock.callCount(), 0);
  assert.equal((await suggestEdits(model, posting, blocks, assessment)).reason, "no-evidence");
  proposals = [{ ...edit, original: "Missing quotation about individual functions" }];
  const rejected = await suggestEdits(model, posting, blocks, assessment);
  assert.equal(rejected.reason, "invalid-suggestions");
  assert.match(rejected.issues[0].issue, /single editable line/);
  proposals = [edit];
  assert.equal((await suggestEdits(model, posting, blocks, assessment)).edits.length, 1);
});
