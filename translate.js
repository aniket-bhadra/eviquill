import { translatorModel } from "./model.js";

// Convert the user's question into an English search query.
export async function translateNode(state) {
  console.log("🌐 Preparing the English search query...");

  const prompt = `
Convert the user's research question into a concise English web search query.

Preserve the original meaning, names, and important technical terms.
If the question is already in English, improve it only if necessary.

Return only the search query. Do not explain anything.

QUESTION:
${state.question}
`;

  try {
    const response = await translatorModel.invoke(prompt);

    return {
      query: String(response.content).trim(),
    };
  } catch (error) {
    console.error("Translation failed:", error.message);

    // Continue searching with the original question.
    return {
      query: state.question,
    };
  }
}
