import { info, warn } from "./ui.js";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// If a model says "try again in 25s", return 25. Otherwise null.
function secondsToWait(error) {
  const match = String(error.message).match(/try again in ([\d.]+)\s*(ms|s)/i);
  if (!match) return null;
  return match[2].toLowerCase() === "ms" ? match[1] / 1000 : Number(match[1]);
}

// Call one model. If it is rate limited, wait a little and try once more.
export async function callOne(model, input) {
  try {
    return await model.invoke(input);
  } catch (error) {
    const wait = secondsToWait(error);
    if (wait === null || wait > 40) throw error;
    info(`Rate limit reached - waiting ${Math.ceil(wait)}s before retrying...`);
    await sleep(wait * 1000 + 500);
    return await model.invoke(input);
  }
}

// Try the main model; if it fails (or gives an unusable answer), try the backups
// in order. `backups` can be one model or a list of models.
// isGood is optional: a function that says if an answer is usable.
export async function callLLM(
  mainModel,
  backups,
  input,
  isGood = () => true,
) {
  const list = Array.isArray(backups) ? backups : [backups];
  const models = [mainModel, ...list].filter(Boolean);
  let lastError = null;

  for (let i = 0; i < models.length; i++) {
    const label = i === 0 ? "Main model" : "Backup model";
    const hasNext = i < models.length - 1;
    try {
      const result = await callOne(models[i], input);
      if (isGood(result)) return result;
      warn(
        `${label} gave an unusable answer.${hasNext ? " Trying next model..." : ""}`,
      );
      lastError = new Error("model gave an unusable answer");
    } catch (error) {
      warn(
        `${label} failed (${String(error.message).slice(0, 80)}).${hasNext ? " Trying next model..." : ""}`,
      );
      lastError = error;
    }
  }

  throw lastError ?? new Error("no model available");
}
