import { callLLM } from "./llmCall.js";
import { summaryModel, summaryBackup } from "./model.js";

// Write the research report from all collected sources.
export async function summarizeNode(state) {
  console.log("📝 Writing the report...");

  const sourcesText = state.results
    .map(
      (r, i) => `${i + 1}. ${r.title}
Perspective: ${r.perspective}
Text: ${r.text}
URL: ${r.url}`,
    )
    .join("\n\n");

  const prompt = `
You are a research assistant.

Answer the question using ONLY the sources below.

Rules:
- Write the answer in the same language as the question.
- Cover supporting AND opposing evidence.
- Say clearly where sources disagree.
- Link every factual claim to its source with a Markdown link.
- Use only URLs from the sources. Never invent facts or URLs.
- Mention missing evidence or limitations.
- If the evidence is not enough, say so.

QUESTION:
${state.question}

SOURCES:
${sourcesText}

Write a clear, structured report.
`;

  const response = await callLLM(summaryModel, summaryBackup, prompt);
  return { summary: String(response.content) };
}
