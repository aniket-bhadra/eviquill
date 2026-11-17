import { callLLM } from "./llmCall.js";
import { summaryModel, summaryBackup } from "./model.js";

// Letters and digits only, lowercase.
// "Weight‑Loss" and "Weight-Loss" become the same text.
function squash(text) {
  return text.toLowerCase().replace(/[^a-z0-9]/g, "");
}



// Models write citations in different ways: 【3】, 【https://...】, 【Medical News Today】.
// This turns all of them into normal Markdown links, using the real URLs from our sources.
function fixCitations(text, results) {
  return text.replace(/【([^】]+)】/g, (match, inside) => {
    // Remove a leading "3†" and a trailing "..." or "…"
    const label = inside
      .replace(/^\d+†/, "")
      .replace(/(\.\.\.|…)\s*$/, "")
      .trim();

    // 【https://...】 -> [source](https://...)
    if (label.startsWith("http")) return `[source](${label})`;

    // 【3】 -> link to source number 3
    if (/^\d+$/.test(label)) {
      const source = results[Number(label) - 1];
      return source ? `[${label}](${source.url})` : match;
    }

    // 【Medical News Today】 -> find the source whose title or web address contains that name
    const wanted = squash(label);
    if (!wanted) return match;

    const source = results.find(
      (r) =>
        squash(r.title || "").includes(wanted) ||
        squash(r.url).includes(wanted),
    );
    return source ? `[${label}](${source.url})` : match;
  });
}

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
- Write the report in English.
- Keep it short: under 400 words.
- Use short headings and bullet points. No tables.
- Cover supporting AND opposing evidence.
- Say clearly where sources disagree.
- Cite sources ONLY as Markdown links, like [Harvard](https://example.com/page).
- Never cite with numbers like [1] or 【1】. Refer to sources by name.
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
  return { summary: fixCitations(String(response.content), state.results) };
}
