import { z } from "zod";
import { callOne } from "./llmCall.js";
import { verifierModel, verifierBackup } from "./model.js";
import { formatAudit } from "./report.js";

// The audit must look like this.
const AuditSchema = z.object({
  claims: z.array(
    z.object({
      claim: z.string(),
      verdict: z.enum(["supported", "contradicted", "unsupported"]),
      source_url: z.string(),
      quote: z.string(),
    }),
  ),
});

// Some models return the answer as a list of parts instead of one string.
function textOf(content) {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => (typeof part === "string" ? part : (part.text ?? "")))
      .join("");
  }
  return String(content);
}

// Models sometimes add thinking text or ```json around the answer.
// Cut out just the { ... } part, then check it with zod.
function parseAudit(text) {
  const clean = text.replace(/<think>[\s\S]*?<\/think>/g, "");
  const start = clean.indexOf("{");
  const end = clean.lastIndexOf("}");
  if (start === -1 || end === -1)
    throw new Error("no JSON found in the answer");
  return AuditSchema.parse(JSON.parse(clean.slice(start, end + 1)));
}

// Make text easy to compare: lowercase, plain quotes and dashes, single spaces.
function normalize(text) {
  return text
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/["“”]/g, "")
    .replace(/[‐‑–—]/g, "-")
    .replace(/\s+/g, " ")
    .trim();
}

// CHECK 1 (plain code, not an LLM):
// Returns "" if the quote is really inside the source text.
// Otherwise returns the reason or the first piece that was NOT found.
function missingPiece(quote, sourceText) {
  // A question is a title, not evidence.
  if (quote.trim().endsWith("?"))
    return "the quote is a question, not evidence";

  const source = normalize(sourceText);

  // The model sometimes joins passages with "[...]" or "...".
  // Check each piece on its own.
  const pieces = quote
    .split(/\[\.\.\.\]|\.\.\.|…/)
    .map(normalize)
    .filter((piece) => piece.length > 0);

  if (pieces.length === 0) return "the quote is empty";

  for (const piece of pieces) {
    if (piece.length < 15) return `piece too short: "${piece}"`;
    if (!source.includes(piece))
      return `not found in source: "${piece.slice(0, 70)}"`;
  }

  return "";
}

// "65 percent" and "65 %" both become "65%", so they can be compared.
function squashNumbers(text) {
  return normalize(text)
    .replace(/\s*percent/g, "%")
    .replace(/\s+%/g, "%");
}

// CHECK 2 (plain code):
// Every percentage or decimal number in the claim must also appear in the quote.
// Returns "" if all are there, otherwise the reason.
function numberNotInQuote(claim, quote) {
  const numbers = squashNumbers(claim).match(/\d[\d,]*\.?\d*%|\d+\.\d+/g) || [];
  const quoteText = squashNumbers(quote);

  const missing = numbers.find((n) => !quoteText.includes(n));
  return missing ? `number not in the quote: "${missing}"` : "";
}

export async function verifyNode(state) {
  console.log("🔗 Auditing the key claims against the sources...");

  const sourcesText = state.results
    .map(
      (r, i) =>
        `${i + 1}. ${r.title}\nText: ${r.text.slice(0, 800)}\nURL: ${r.url}`,
    )
    .join("\n\n");

  const prompt = `
You are a strict fact checker.

Take the 5 to 10 most important factual claims from the REPORT.
Each claim must be ONE short fact (under 25 words), written in the REPORT's own words.
For each claim, find it in the SOURCES and decide:
- verdict: "supported", "contradicted", or "unsupported"
- source_url: the URL of the source you used
- quote: ONE passage copied EXACTLY from that source. No changes, no "...", no "[...]".
  The quote must directly say the claim.

If a source says the OPPOSITE of the claim, use verdict "contradicted".
If no source says it, use verdict "unsupported" and empty strings.
Never invent quotes or URLs.

Reply with ONLY valid JSON, nothing else, in exactly this shape:
{"claims":[{"claim":"...","verdict":"supported","source_url":"...","quote":"..."}]}
Escape any double quotes inside a quote with a backslash.

REPORT:
${state.summary}

SOURCES:
${sourcesText}
`;

  // Try the main model, then the backup. Each must give valid JSON.
  let audit = null;
  for (const model of [verifierModel, verifierBackup]) {
    try {
      const response = await callOne(model, prompt);
      audit = parseAudit(textOf(response.content));
      break;
    } catch (error) {
      console.log(
        `   ⚠️  Audit attempt failed: ${String(error.message).slice(0, 80)}`,
      );
    }
  }

  if (!audit) {
    return {
      claims: [],
      finalAnswer:
        state.summary +
        "\n\n⚠️ NOT VERIFIED: the claim audit failed, so treat this report with care.",
    };
  }

  // Check every quote with code. A fake or weak quote becomes "unsupported".
  const claims = audit.claims.map((c) => {
    if (c.verdict === "unsupported") return { ...c, note: "" };

    const source = state.results.find((r) => r.url === c.source_url);
    if (!source) {
      return {
        ...c,
        verdict: "unsupported",
        note: "source URL is not one of our sources",
      };
    }

    const problem =
      missingPiece(c.quote, source.text) || numberNotInQuote(c.claim, c.quote);
    if (problem) {
      return { ...c, verdict: "unsupported", note: problem };
    }

    return { ...c, note: "" };
  });

  return {
    claims,
    finalAnswer: state.summary + "\n\n" + formatAudit(claims),
  };
}
