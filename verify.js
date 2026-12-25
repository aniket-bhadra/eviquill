import { z } from "zod";
import { callOne, callLLM } from "./llmCall.js";
import {
  verifierModel,
  verifierBackup,
  judgeModel,
  judgeBackup,
} from "./model.js";
import { formatAudit } from "./report.js";
import { parseJson, textOf } from "./jsonHelpers.js";
import { missingPiece, normalize, numberNotInQuote } from "./checks.js";
import { section, line as uiLine, success, warn, withSpinner } from "./ui.js";

// The audit must look like this. The report is split into numbered sentences
// by code first, so the model has to give a verdict for every number.
const AuditSchema = z.object({
  claims: z.array(
    z.object({
      number: z.coerce.number(),
      verdict: z.enum(["supported", "contradicted", "unsupported", "not_a_claim"]),
      source_url: z.string().default(""),
      quote: z.string().default(""),
      reason: z.string().default(""),
    }),
  ),
});

// The meaning check must look like this.
const JudgeSchema = z.object({
  results: z.array(
    z.object({
      number: z.coerce.number(),
      reason: z.string(),
      answer: z.enum(["yes", "partly", "no"]),
    }),
  ),
});

// Split the report into sentences so EVERY factual sentence gets audited.
// Headings and structural labels are skipped here.
export function splitSentences(report) {
  const sentences = [];
  const lines = String(report ?? "").split(/\r?\n/);

  for (const raw of lines) {
    let line = raw.trim();
    if (!line) continue;
    if (/^#{1,6}\s/.test(line)) continue; // Markdown heading
    if (/^[-*_]{3,}$/.test(line)) continue; // horizontal rule
    if (/^\*\*[^*]+\*\*:?$/.test(line)) continue; // bold-only label
    line = line.replace(/^[-*•]\s+/, ""); // bullet marker

    const parts = line.split(/(?<=[.!?])\s+(?=[A-Z0-9"“(\[*_])/);
    for (const part of parts) {
      const sentence = part.trim();
      if (!sentence) continue;
      if (!/[A-Za-z]{3,}/.test(sentence)) continue;
      sentences.push(sentence);
    }
  }
  return sentences;
}

// URLs the sentence itself links to, e.g. [Harvard](https://example.com).
// Allows simple balanced parentheses inside URLs (e.g. Wikipedia titles).
const LINK_URL = String.raw`(https?:\/\/(?:[^()\s]|\([^()\s]*\))*)`;

export function citationUrls(sentence) {
  const urls = [];
  const re = new RegExp(String.raw`\]\(${LINK_URL}\)`, "g");
  let match;
  while ((match = re.exec(sentence))) {
    urls.push(match[1].replace(/[.,;:]+$/, ""));
  }
  return urls;
}

// The claim without Markdown link targets (so URLs don't affect number checks).
export function plainClaim(sentence) {
  const link = new RegExp(String.raw`\[([^\]]+)\]\(${LINK_URL}\)`, "g");
  return sentence
    .replace(link, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

// Attribution wording the writer puts around a citation link, like
// "according to [The CODEW](url)" or "as noted by [Start-Smart](url)".
const ATTRIBUTION = String.raw`(?:according\s+to|as\s+(?:stated|reported|noted|highlighted|outlined|described|explained|mentioned|written|found)\s+by|(?:stated|reported|noted|highlighted|outlined|described|explained|mentioned|written|found)\s+by|per)`;
const LINK = String.raw`\[[^\]]+\]\([^)]*\)`;
const SAY_VERB =
  "(?:states|notes|reports|says|explains|highlights|outlines|describes|mentions|writes|finds|found|shows)";

// The claim without source attribution, for the meaning check.
// "X is true according to [The CODEW](url)." -> "X is true"
// The link is still checked separately by code, so removing the attribution
// does not make the audit weaker; it stops the judge rejecting every sentence
// just because the source name is not inside the quote.
export function claimForJudge(sentence) {
  let text = String(sentence ?? "")
    .replace(/\s+/g, " ")
    .trim();
  if (!text) return "";

  const trailing = new RegExp(
    String.raw`[\s,;:-]*${ATTRIBUTION}\s+${LINK}\s*[.!?]?\s*$`,
    "i",
  );
  text = text.replace(trailing, "");

  const leading = new RegExp(
    String.raw`^${ATTRIBUTION}\s+${LINK}\s*[,;:-]?\s*`,
    "i",
  );
  text = text.replace(leading, "");

  const sourceSays = new RegExp(
    String.raw`^(?:as\s+)?${LINK}\s+${SAY_VERB}\s*,?\s*(?:that\s+)?`,
    "i",
  );
  text = text.replace(sourceSays, "");

  const asSourceSays = new RegExp(
    String.raw`^as\s+${LINK}\s+${SAY_VERB}\s*,?\s*`,
    "i",
  );
  text = text.replace(asSourceSays, "");

  // Any remaining inline link keeps its visible words (they may be the subject).
  text = text.replace(new RegExp(String.raw`\[([^\]]+)\]\([^)]*\)`, "g"), "$1");
  text = text
    .replace(/\s+/g, " ")
    .replace(/[\s,;:-]+$/, "")
    .trim();
  return text || plainClaim(sentence);
}

// A small window of the real source text around a quote. Helps the meaning
// check see what pronouns like "they" or "it" refer to in the original page.
export function contextForQuote(quote, sourceText) {
  const pieces = String(quote ?? "")
    .split(/\[\.\.\.\]|\.\.\.|…/)
    .map(normalize)
    .filter(Boolean);
  if (pieces.length === 0) return "";

  const source = normalize(sourceText);
  const at = source.indexOf(pieces[0]);
  if (at < 0) return "";

  const start = Math.max(0, at - 180);
  const end = Math.min(source.length, at + pieces[0].length + 80);
  const snippet = source.slice(start, end).trim();
  return `${start > 0 ? "... " : ""}${snippet}${end < source.length ? " ..." : ""}`;
}

// Ask the auditor for a verdict on every numbered sentence.
async function runAudit(prompt, sentenceCount) {
  const backups = Array.isArray(verifierBackup)
    ? verifierBackup
    : [verifierBackup];
  const models = [verifierModel, ...backups].filter(Boolean);

  for (const model of models) {
    try {
      const response = await callOne(model, prompt);
      const audit = parseJson(textOf(response.content), AuditSchema);
      const useful = audit.claims.some(
        (c) => c.number >= 1 && c.number <= sentenceCount,
      );
      if (!useful) throw new Error("auditor returned no usable verdicts");
      return audit;
    } catch (error) {
      warn(`Audit attempt failed: ${String(error.message).slice(0, 80)}`);
    }
  }
  return null;
}

// CHECK 3 (a second model, on purpose a different one from the auditor):
// does the quote really say the claim?
// Returns a list like [{ answer: "yes", reason: "..." }] in the same order as the claims,
// or null if the check failed.
async function judgeClaims(claims, results = []) {
  const items = claims
    .map((c, i) => {
      const source = results.find((r) => r.url === c.source_url);
      const context = source
        ? contextForQuote(c.quote, source.fullText || source.text || "")
        : "";
      return (
        `${i + 1}. CLAIM: ${c.judge_claim || c.claim}\n   QUOTE: ${c.quote}` +
        (context ? `\n   SOURCE CONTEXT: ${context}` : "")
      );
    })
    .join("\n\n");

  const prompt = `
You check claims against quotes.

The CLAIM may mention where it came from (for example "according to X",
"as stated by X", "noted by X") - that is citation metadata, not part of the
factual claim. Ignore it and judge only the factual statement.
A pronoun in the QUOTE (like "it" or "they") can refer to the subject in the
CLAIM when the SOURCE CONTEXT shows that is what the quote is about.

For each numbered item, decide whether the QUOTE supports the CLAIM:
- "yes": the quote says the same thing as the claim. Different wording, synonyms, or pronouns are fine.
- "partly": the claim has a specific number, name, time period or condition that the quote (and its SOURCE CONTEXT) does not show.
- "no": the quote is about something else, or says the opposite.

Judge ONLY from the QUOTE. Use SOURCE CONTEXT only to understand what a pronoun
in the quote refers to, not as extra evidence. Do not use your own knowledge.
For each item, first write a short reason (under 20 words), then the answer.

Reply with ONLY valid JSON, nothing else, in exactly this shape:
{"results":[{"number":1,"reason":"...","answer":"yes"}]}

ITEMS:
${items}
`;

  const parseJudge = (res) => {
    const judged = parseJson(textOf(res.content), JudgeSchema);
    if (judged.results.length === 0) throw new Error("judge returned no results");
    return judged;
  };

  try {
    const response = await callLLM(judgeModel, judgeBackup, prompt, (res) => {
      try {
        parseJudge(res);
        return true;
      } catch {
        return false;
      }
    });
    const judged = parseJudge(response);
    return claims.map(
      (_, i) =>
        judged.results.find((r) => r.number === i + 1) ?? {
          answer: "no",
          reason: "the meaning check gave no answer",
        },
    );
  } catch (error) {
    warn(`Meaning check skipped: ${String(error.message).slice(0, 80)}`);
    return null;
  }
}

export async function verifyNode(state) {
  section("AUDITING EVERY CLAIM");

  const sentenceList = splitSentences(state.summary);
  if (sentenceList.length === 0) {
    throw new Error(
      "The report is empty or has no sentences to audit, so nothing was saved.",
    );
  }

  uiLine(
    `Auditing ${sentenceList.length} report sentence(s) against ${(state.notes ?? []).length} evidence note(s)...`,
  );

  // Give the auditor the evidence notes (short) instead of every full page.
  // Each note already has a quote verified against the page text by code.
  // This keeps the request small enough for Groq's 8K tokens/min Qwen limit.
  const notesText = (state.notes ?? [])
    .map(
      (n, i) => `${i + 1}. FACT: ${n.fact}
   QUOTE: "${n.quote}"
   SOURCE: ${n.title} — ${n.url}`,
    )
    .join("\n\n");

  const numbered = sentenceList
    .map((sentence, i) => `${i + 1}. ${sentence}`)
    .join("\n");

  const prompt = `
You are a strict fact checker.

The REPORT below was split into ${sentenceList.length} numbered sentences.
Check EVERY numbered sentence against the EVIDENCE NOTES below.
Each note has a FACT, an exact QUOTE from its source, and the source URL.

For each number, return:
- "number": the sentence number
- "verdict":
  - "supported": a note's fact and quote directly support the sentence
  - "contradicted": a note says the opposite of the sentence
  - "unsupported": no note supports the sentence
  - "not_a_claim": the sentence is only a heading, label, question, transition,
    or a statement about missing evidence/limitations with no factual claim about the topic
- "source_url": URL of the note's source you used ("" for unsupported/not_a_claim)
- "quote": copy the exact QUOTE text from that note ("" for unsupported/not_a_claim)
- "reason": short reason under 20 words ("" if supported)

Never invent quotes or URLs. Use ONLY the EVIDENCE NOTES, not your own knowledge.
If a supported sentence adds details that are not in the chosen note's fact or quote,
use verdict "unsupported". Ignore source names and attribution words like
"according to X" or "as stated by X" when checking for added details - they are
citation labels, not facts.
The sentence may contain Markdown links; its link should match the source_url you use.

Reply with ONLY valid JSON, nothing else, in exactly this shape:
{"claims":[{"number":1,"verdict":"supported","source_url":"...","quote":"...","reason":""}]}
Return one object for EVERY number from 1 to ${sentenceList.length}.
Escape any double quotes inside strings with a backslash.

SENTENCES:
${numbered}

EVIDENCE NOTES:
${notesText}
`;

  // Try the main auditor, then the backup. Each must give valid JSON.
  const audit = await withSpinner(
    "Auditing every sentence against the evidence notes...",
    () => runAudit(prompt, sentenceList.length),
  );

  if (!audit) {
    return {
      claims: [],
      finalAnswer:
        state.summary +
        "\n\nNOT VERIFIED: the claim audit failed, so treat this report with care.",
    };
  }

  // Checks 1 and 2 (code): citation link, quote exists in source, numbers match.
  let claims = [];
  sentenceList.forEach((sentence, index) => {
    const number = index + 1;
    const claim = plainClaim(sentence);
    const item = audit.claims.find((c) => c.number === number);

    if (!item) {
      claims.push({
        claim,
        verdict: "unsupported",
        source_url: "",
        quote: "",
        note: "the auditor did not check this sentence",
      });
      return;
    }

    if (item.verdict === "not_a_claim") return; // heading/transition/limitation

    const reason = (item.reason || "").trim();

    if (item.verdict === "unsupported") {
      claims.push({
        claim,
        verdict: "unsupported",
        source_url: "",
        quote: "",
        note: reason || "no source supports this sentence",
      });
      return;
    }

    const links = citationUrls(sentence);
    if (links.length === 0) {
      claims.push({
        claim,
        verdict: "unsupported",
        source_url: item.source_url || "",
        quote: item.quote || "",
        note: "the sentence has no source link",
      });
      return;
    }

    if (!links.includes(item.source_url)) {
      claims.push({
        claim,
        verdict: "unsupported",
        source_url: item.source_url || "",
        quote: item.quote || "",
        note: "the sentence links to a different source than the quote",
      });
      return;
    }

    const source = state.results.find((r) => r.url === item.source_url);
    if (!source) {
      claims.push({
        claim,
        verdict: "unsupported",
        source_url: item.source_url || "",
        quote: item.quote || "",
        note: "source URL is not one of our sources",
      });
      return;
    }

    const problem =
      missingPiece(item.quote, source.fullText || source.text || "") ||
      numberNotInQuote(claim, item.quote);

    if (problem) {
      claims.push({
        claim,
        verdict: "unsupported",
        source_url: item.source_url || "",
        quote: item.quote || "",
        note: problem,
      });
      return;
    }

    claims.push({
      claim,
      judge_claim: claimForJudge(sentence),
      verdict: item.verdict,
      source_url: item.source_url,
      quote: item.quote,
      note: item.verdict === "contradicted" ? reason : "",
    });
  });

  // Check 3 (second model): only claims that passed so far are checked for meaning.
  const toJudge = claims.filter((c) => c.verdict === "supported");

  if (toJudge.length > 0) {
    const answers = await withSpinner(
      "Checking each quote against its claim with a second model...",
      () => judgeClaims(toJudge, state.results),
    );

    if (answers) {
      let n = 0;
      claims = claims.map((c) => {
        if (c.verdict !== "supported") return c;

        const { answer, reason } = answers[n++];
        if (answer === "yes") return c;

        const what =
          answer === "partly"
            ? "the quote says only part of the claim"
            : "the quote does not say the claim";
        return {
          ...c,
          verdict: "unsupported",
          note: reason ? `${what}: ${reason}` : what,
        };
      });
    }
  }

  claims = claims.map(({ judge_claim, ...claim }) => claim);

  const supported = claims.filter((c) => c.verdict === "supported").length;
  const contradicted = claims.filter((c) => c.verdict === "contradicted").length;
  const unsupported = claims.filter((c) => c.verdict === "unsupported").length;
  success(
    `Audit complete - ${supported}/${claims.length} supported, ${contradicted} contradicted, ${unsupported} unsupported`,
  );

  return {
    claims,
    finalAnswer: state.summary + "\n\n" + formatAudit(claims),
  };
}
