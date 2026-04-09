// The summarize node: asks Gemini to turn the search results into a direct answer.
import { model } from "./model.js";

export async function summarizeNode(state) {
  console.log("📝 Summarizing the results...");

  const resultsText = state.results
    .map((r, i) => `${i + 1}. ${r.title}\n${r.content}\n(${r.url})`)
    .join("\n\n");

  const prompt = `
You are a research assistant. Write a clear, direct answer to the user's question using ONLY the search results below.

QUESTION:
${state.question}

SEARCH RESULTS:
${resultsText}

Write the final answer now:`;

  const response = await model.invoke(prompt);
  return { summary: String(response.content) };
}