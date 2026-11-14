// One helper for every node: try the main model, if it fails try the backup.
export async function callLLM(mainModel, backupModel, input) {
  try {
    return await mainModel.invoke(input);
  } catch (error) {
    console.log(
      `   ⚠️  Main model failed (${String(error.message).slice(0, 80)}). Trying backup...`,
    );
    return await backupModel.invoke(input);
  }
}
