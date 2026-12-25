import { callLLM } from "./llmCall.js";
import { summaryModel, summaryBackup } from "./model.js";
import { textOf } from "./jsonHelpers.js";
import { section, success, warn, withSpinner } from "./ui.js";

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

// Clean up duplicated links the writer sometimes produces:
// [Name](url)(url) -> [Name](url), and back-to-back identical Markdown links -> one.
function cleanLinks(text) {
  let cleaned = text.replace(
    /(\]\((https?:\/\/[^)\s]+)\))\(([^)\s]+)\)/g,
    (match, fullLink, url, duplicate) =>
      url === duplicate ? fullLink : match,
  );
  cleaned = cleaned.replace(
    /(\[[^\]]+\]\((https?:\/\/[^)\s]+)\))\s*\1/g,
    "$1",
  );
  return cleaned;
}

// Turn a model answer into report text and reject empty/useless answers.
export function prepareReport(response, results = []) {
  const text = cleanLinks(fixCitations(textOf(response?.content), results));
  return text.trim();
}

// A usable report has real prose and at least one Markdown source link.
export function reportIsUsable(report) {
  const text = String(report ?? "").trim();
  if (text.length < 40) return false;
  if (!/\]\(https?:\/\//.test(text)) return false;

  return text.split(/\r?\n/).some((raw) => {
    let line = raw.trim();
    if (!line) return false;
    if (/^#{1,6}\s/.test(line)) return false; // Markdown heading
    if (/^[-*_]{3,}$/.test(line)) return false; // horizontal rule
    if (/^\*\*[^*]+\*\*:?$/.test(line)) return false; // bold-only label
    line = line.replace(/^[-*•]\s+/, ""); // bullet marker
    return /[A-Za-z]{3,}/.test(line);
  });
}

// Write the research report from the evidence notes only.
export async function summarizeNode(state) {
  section("WRITING THE REPORT");

  if (state.notes.length === 0) {
    warn("No evidence notes were found - no report can be written.");
    return {
      summary:
        "The available sources did not contain usable evidence notes, so no report could be written.",
    };
  }

  const notesText = state.notes
    .map(
      (n, i) => `${i + 1}. FACT: ${n.fact}
   QUOTE: "${n.quote}"
   SOURCE: ${n.title} — ${n.url}`,
    )
    .join("\n\n");

  const subQuestionsText = (state.subQuestions ?? [])
    .map((q, i) => `${i + 1}. ${q}`)
    .join("\n");

  const prompt = `
You are a research assistant.

Write a short research report using ONLY the evidence notes below.

Rules:
- Write the report in English.
- Keep it short: under 400 words.
- Use short headings and bullet points. No tables.
- ONE sentence = ONE note = ONE source link. Never combine two facts, two notes,
  or two points from the same source into one sentence with "and". If another note
  adds a related point, write it as a separate bullet sentence with its own link.
- Use ONLY the note's FACT and QUOTE. Do not add extra details (names, doses,
  timings, mechanisms, numbers, conditions) unless the note states them.
- A sentence must say only what its ONE quote says. If a note's quote is just a
  list, heading, or fragment and does not state the whole claim, skip that note
  or state only what the quote actually says. Never add a verb like "are automated"
  or "is required" if the quote does not contain it.
- CRITICAL: EVERY sentence that states a fact, number, effect, or limitation MUST
  contain exactly ONE Markdown link to that note's source URL, like
  [Harvard](https://example.com/page). No exceptions. A sentence with no link,
  or with multiple links, will be rejected by the fact-checker.
- Do not repeat the same link inside a sentence or write (url)(url).
- Use only URLs from the notes. Never invent facts or URLs.
- Never cite with numbers like [1] or 【1】. Refer to sources by name.
- Cover supporting AND opposing evidence. Say clearly where sources disagree,
  using separate linked sentences for each side.
- Only state a limitation if it is written in the notes, and include its source link.
  If no note mentions limitations, do not write a limitations section.
- If the evidence is not enough, say so, but link the note that shows the gap.
- Answer the sub-questions through the report's sections. Do NOT add a separate
  "Answering the sub-questions" list at the end.

QUESTION:
${state.question}

SUB-QUESTIONS (answer through the report; do not repeat them as a list):
${subQuestionsText}

EVIDENCE NOTES:
${notesText}

Write a clear, structured report.
`;

  // The writer sometimes returns empty text (e.g. Groq reasoning model).
  // Treat that as a failed answer so the next model is tried.
  const isGood = (response) =>
    reportIsUsable(prepareReport(response, state.results));

  let response;
  try {
    response = await withSpinner(
      `Drafting the report from ${state.notes.length} evidence note(s)...`,
      () => callLLM(summaryModel, summaryBackup, prompt, isGood),
    );
  } catch (error) {
    throw new Error(
      `Could not write the report: ${String(error.message).slice(0, 120)}`,
    );
  }

  const summary = prepareReport(response, state.results);
  if (!reportIsUsable(summary)) {
    throw new Error(
      "Could not write the report: every model returned an empty or unusable answer.",
    );
  }
  const wordCount = summary.split(/\s+/).filter(Boolean).length;
  success(`Report drafted - ${wordCount} words`);
  return { summary };
}
