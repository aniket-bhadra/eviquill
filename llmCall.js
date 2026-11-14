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
    console.log(`   ⏳ Rate limit. Waiting ${Math.ceil(wait)}s...`);
    await sleep(wait * 1000 + 500);
    return await model.invoke(input);
  }
}

// Try the main model, if it fails try the backup.
export async function callLLM(mainModel, backupModel, input) {
  try {
    return await callOne(mainModel, input);
  } catch (error) {
    console.log(
      `   ⚠️  Main model failed (${String(error.message).slice(0, 80)}). Trying backup...`,
    );
    return await callOne(backupModel, input);
  }
}
