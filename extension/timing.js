export function formatTime(seconds) {
  const rounded = Math.max(1, Math.ceil(seconds));
  const minutes = Math.floor(rounded / 60);
  const remainder = rounded % 60;
  return minutes ? `${minutes}m ${String(remainder).padStart(2, "0")}s` : `${remainder}s`;
}

export function timingLabel(estimate, elapsed) {
  return elapsed < estimate
    ? `About ${formatTime(estimate - elapsed)} remaining · ${formatTime(elapsed)} elapsed`
    : `Taking longer than estimated · ${formatTime(elapsed)} elapsed`;
}

const defaults = { match: 45, generate: 30 };
const key = (model, stage) => `timing:${model}:${stage === "match" ? "match-v2" : stage}`;

export async function estimateTime(model, stage) {
  const id = key(model, stage);
  const values = await chrome.storage.local.get(id);
  return values[id] || defaults[stage];
}

export async function recordTime(model, stage, seconds) {
  const id = key(model, stage);
  const previous = await estimateTime(model, stage);
  await chrome.storage.local.set({ [id]: Math.max(5, Math.round(previous * 0.45 + seconds * 0.55)) });
}
