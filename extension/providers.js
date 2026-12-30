export const providers = {
  openai: { label: "ChatGPT (OpenAI)", model: "gpt-5.4-mini" },
  anthropic: { label: "Claude (Anthropic)", model: "claude-haiku-5-5" },
  grok: { label: "Grok", model: "grok-4.7" },
};

const endpoints = {
  openai: "https://api.openai.com/v1/responses",
  anthropic: "https://api.anthropic.com/v1/messages",
  grok: "https://api.grok.com/v1/responses",
};

export function providerPermission(provider) {
  if (!Object.hasOwn(endpoints, provider)) throw new Error("Choose a supported provider.");
  return { origins: [new URL(endpoints[provider]).origin + "/*"] };
}

export async function connectProvider({ provider, model, key }) {
  const permission = providerPermission(provider);
  if (!validModel(model) || /^(?:sk-|xai-)/i.test(model) || model === key) {
    throw new Error("Enter a valid API model ID.");
  }
  if (typeof key !== "string" || !/^[!-~]+$/.test(key)) throw new Error("Enter your provider API key without spaces.");
  if (!await chrome.permissions.request(permission)) {
    throw new Error("Allow access to the selected provider to continue.");
  }
  await chrome.storage.session.set({ connection: { provider, model, key } });
}

export const validModel = (model) => typeof model === "string" && /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/.test(model);

const text = { type: "string" };
const object = (properties) => ({
  type: "object", properties, required: Object.keys(properties), additionalProperties: false,
});
const list = (items) => ({ type: "array", items });
export const matchSchema = object({
  isJobPosting: { type: "boolean" },
  requiredSkills: list(text),
  preferredSkills: list(text),
  qualifications: list(text),
  proof: list({ type: "integer" }),
});
export const editSchema = object({
  edits: list(object({
    id: { type: "integer" },
    skill: text,
    original: text,
    replacement: text,
  })),
});

// Ollama supports array limits beyond the common cloud schema subset.
export function localSchema(schema) {
  const copy = structuredClone(schema);
  const limits = schema === matchSchema
    ? { requiredSkills: 16, preferredSkills: 12, qualifications: 5, proof: 33 }
    : { edits: 16 };
  for (const [name, limit] of Object.entries(limits)) copy.properties[name].maxItems = limit;
  return copy;
}

export async function cloudChat({ provider, model }, system, input, schema, signal) {
  const permission = providerPermission(provider);
  const { connection } = await chrome.storage.session.get("connection");
  if (!connection?.key || connection.provider !== provider || connection.model !== model ||
      !await chrome.permissions.contains(permission)) {
    throw new Error("The connection changed. Reconnect in provider settings.");
  }
  const key = connection.key;
  const label = providers[provider].label;
  const operation = schema === matchSchema ? "match" : "edit";
  const format = { type: "json_schema", schema };
  const claude = provider === "anthropic";
  const headers = claude
    ? { "x-api-key": key, "anthropic-version": "2023-06-01", "anthropic-dangerous-direct-browser-access": "true" }
    : { Authorization: `Bearer ${key}` };
  const body = claude
    ? { model, system, messages: [{ role: "user", content: input }], max_tokens: 4096, output_config: { format } }
    : {
        model, store: false, max_output_tokens: 8192,
        input: [{ role: "system", content: system }, { role: "user", content: input }],
        text: { format: { ...format, name: operation, strict: true } },
      };
  const deadline = AbortSignal.timeout(240_000);
  let response;
  try {
    response = await fetch(endpoints[provider], {
      method: "POST", headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify(body), signal: signal ? AbortSignal.any([signal, deadline]) : deadline,
      redirect: "error", credentials: "omit", cache: "no-store", referrerPolicy: "no-referrer",
    });
  } catch {
    if (signal?.aborted) throw signal.reason;
    if (deadline.aborted) throw new Error(`${label} timed out. Try again.`);
    throw new Error(`Could not reach ${label}. Check your connection and Chrome site permissions.`);
  }
  // Never display provider error bodies, which can contain credentials or personal data.
  if (!response.ok) {
    const accessError = `Check your ${label} API key and model access.`;
    if ([401, 403].includes(response.status)) throw new Error(accessError);
    if (provider === "grok" && response.status === 400) {
      const error = await response.json().catch(() => null);
      const message = error?.error?.message ?? error?.error ?? error?.message;
      if (typeof message === "string" && /^(?:incorrect|invalid|missing) api key\b/i.test(message)) {
        throw new Error(accessError);
      }
    }
    if ([400, 404, 422].includes(response.status)) throw new Error("Check the model ID and its structured output support.");
    if ([402, 429].includes(response.status)) throw new Error(`Check your ${label} API quota and billing.`);
    throw new Error(`${label} could not complete the request. Try again.`);
  }
  const result = await response.json().catch(() => null);
  const blocks = claude
    ? result?.stop_reason === "end_turn" && result.content
    : result?.status === "completed" && result.output?.find?.(item => item.type === "message")?.content;
  const content = blocks?.find?.(block => block.type === (claude ? "text" : "output_text"))?.text;
  if (typeof content !== "string") throw new Error(`${label} could not complete the request. Try again.`);
  return content;
}
