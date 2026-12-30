import assert from "node:assert/strict";
import test from "node:test";
import { matchResume, suggestEdits } from "../extension/ollama.js";
import { connectProvider, providers } from "../extension/providers.js";

const keys = { openai: "fixture-openai", anthropic: "fixture-claude", grok: "fixture-grok" };
const job = { description: "Required skills include Node.js and unit testing." };
const original = "wrote automated tests for individual functions";
const resume = { text: "Built Node.js services and " + original };
const match = {
  isJobPosting: true, requiredSkills: ["Node.js", "unit testing"], preferredSkills: [],
  qualifications: [], proof: [0, -1],
};
const edits = [{ id: 1, skill: "unit testing", original, replacement: "handled unit testing for individual functions" }];

function fixture(t, upstream, grant = true) {
  const session = {};
  const requested = [];
  globalThis.chrome = {
    permissions: {
      request: async ({ origins }) => { requested.push(...origins); return grant; },
      contains: async ({ origins }) => grant && origins[0] === requested.at(-1),
    },
    storage: { session: {
      get: async () => session,
      set: async values => Object.assign(session, values),
    } },
  };
  t.after(() => { delete globalThis.chrome; });
  t.mock.method(globalThis, "fetch", upstream);
  return { session, requested };
}

test("each cloud provider uses its own credentials, schema and response format for both workflows", async (t) => {
  const endpoints = {
    openai: "https://api.openai.com/v1/responses",
    anthropic: "https://api.anthropic.com/v1/messages",
    grok: "https://api.grok.com/v1/responses",
  };
  const requests = [];
  const { requested } = fixture(t, (url, init) => {
    const body = JSON.parse(init.body);
    requests.push({ url, body, headers: init.headers });
    const input = body.input?.[1].content ?? body.messages[0].content;
    const text = JSON.stringify(input.includes("targetSkills") ? { edits } : match);
    if (url === endpoints.anthropic) {
      return Response.json({ stop_reason: "end_turn", content: [{ type: "text", text }] });
    }
    return Response.json({ status: "completed", output: [
      { type: "reasoning" }, { type: "message", content: [{ type: "output_text", text }] },
    ] });
  });
  for (const [provider, { model }] of Object.entries(providers)) {
    const connection = { provider, model };
    await connectProvider({ ...connection, key: keys[provider] });
    assert.equal(requested.at(-1), new URL(endpoints[provider]).origin + "/*");
    assert.equal(requests.length, 0);
    const assessment = await matchResume(connection, job, resume);
    assert.deepEqual(assessment.skills.map(item => item.matched), [true, false]);
    const draft = await suggestEdits(connection, job, [{ id: 1, text: original, editable: true }], assessment);
    assert.equal(draft.edits[0].replacement, edits[0].replacement);
    assert.equal(requests.length, 2);
    for (const { url, body, headers } of requests.splice(0)) {
      assert.equal(url, endpoints[provider]);
      assert.equal(body.model, model);
      assert.equal(JSON.stringify(body).includes(keys[provider]), false);
      if (provider === "anthropic") {
        assert.equal(headers["x-api-key"], keys[provider]);
        assert.equal(body.output_config.format.type, "json_schema");
      } else {
        assert.equal(headers.Authorization, `Bearer ${keys[provider]}`);
        assert.equal(body.store, false);
        assert.equal(body.text.format.strict, true);
        assert.deepEqual(body.input.map(message => message.role), ["system", "user"]);
      }
    }
  }
});

test("invalid settings, refused permissions and a cleared session prevent cloud requests", async (t) => {
  const { session, requested } = fixture(t, () => assert.fail("Unexpected network request"), false);
  const connection = { provider: "openai", model: "test", key: keys.openai };
  await assert.rejects(connectProvider({ ...connection, provider: "constructor" }), /supported provider/);
  await assert.rejects(connectProvider({ ...connection, model: "https://example.org" }), /model ID/);
  await assert.rejects(connectProvider({ ...connection, model: "sk-test" }), /model ID/);
  await assert.rejects(connectProvider({ ...connection, key: " " }), /API key/);
  assert.deepEqual(requested, []);
  await assert.rejects(connectProvider(connection), /Allow access/);
  assert.deepEqual(session, {});
  await assert.rejects(matchResume(connection, job, resume), /Reconnect/);
});

test("a disconnected or changed provider cannot reuse a saved key", async (t) => {
  const { session } = fixture(t, () => assert.fail("Unexpected network request"));
  const connection = { provider: "openai", model: "test" };
  await connectProvider({ ...connection, key: keys.openai });
  await assert.rejects(matchResume({ ...connection, provider: "grok" }, job, resume), /Reconnect/);
  delete session.connection;
  await assert.rejects(matchResume(connection, job, resume), /Reconnect/);
});

test("Grok can return HTTP 400 for a bad key or a bad model", async (t) => {
  let reply = Response.json({ error: "Incorrect API key provided. private input" }, { status: 400 });
  fixture(t, () => reply);
  const connection = { provider: "grok", model: "test" };
  await connectProvider({ ...connection, key: keys.grok });
  await assert.rejects(matchResume(connection, job, resume), { message: "Check your Grok API key and model access." });
  reply = Response.json({ error: "Unknown model" }, { status: 400 });
  await assert.rejects(matchResume(connection, job, resume), /Check the model ID/);
});

test("errors and incomplete responses fail closed without exposing provider error bodies", async (t) => {
  let reply = Response.json({ error: "private input" }, { status: 401 });
  fixture(t, () => reply);
  const connection = { provider: "openai", model: "test" };
  await connectProvider({ ...connection, key: keys.openai });
  await assert.rejects(matchResume(connection, job, resume), /Check your ChatGPT .* API key/);
  reply = Response.json({ status: "incomplete", output: [] });
  await assert.rejects(matchResume(connection, job, resume), /could not complete/);
  reply = Response.json({ status: "completed", output: [
    { type: "message", content: [{ type: "output_text", text: "invalid" }] },
  ] });
  await assert.rejects(matchResume(connection, job, resume), /invalid JSON/);
});
