import { summaryModel } from "./model.js";

// Summarize research from all collected sources.
export async function summarizeNode(state) {
  console.log("📝 Summarizing the research...");

  const resultsText = state.results
    .map(
      (result, index) =>
        `${index + 1}. ${result.title}
Perspective: ${result.perspective}
Content: ${result.content}
URL: ${result.url}`,
    )
    .join("\n\n");

  const prompt = `
You are a research assistant.

Answer the user's question using ONLY the supplied search results.

Requirements:
- Answer in the same language as the original question.
- Consider supporting and opposing evidence.
- Identify disagreements between sources.
- Do not invent facts or citations.
- Link factual claims to relevant sources using Markdown links.
- Use only URLs supplied in the search results.
- Mention important limitations or missing evidence.
- If evidence is insufficient, state that clearly.

ORIGINAL QUESTION:
${state.question}

SEARCH RESULTS:
${resultsText}

Write a clear, structured research report.
`;

  try {
    const response = await summaryModel.invoke(prompt);

    return {
      summary: String(response.content),
    };
  } catch (error) {
    console.error("Summarization failed:", error.message);
    throw error;
  }
}
