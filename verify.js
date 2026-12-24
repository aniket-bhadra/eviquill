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
import { missingPiece, numberNotInQuote } from "./checks.js";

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
      console.log(
        `   ⚠️  Audit attempt failed: ${String(error.message).slice(0, 80)}`,
      );
    }
  }
  return null;
}

// CHECK 3 (a second model, on purpose a different one from the auditor):
// does the quote really say the claim?
// Returns a list like [{ answer: "yes", reason: "..." }] in the same order as the claims,
// or null if the check failed.
async function judgeClaims(claims) {
  const items = claims
    .map((c, i) => `${i + 1}. CLAIM: ${c.claim}\n   QUOTE: ${c.quote}`)
    .join("\n\n");

  const prompt = `
You check claims against quotes.

For each numbered item, decide whether the QUOTE supports the CLAIM:
- "yes": the quote says the same thing as the claim. Different wording is fine.
- "partly": the claim has a specific number, name, time period or condition that the quote does not contain.
- "no": the quote is about something else, or says the opposite.

Judge ONLY from the quote. Do not use your own knowledge.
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
    console.log(
      `   ⚠️  Meaning check skipped: ${String(error.message).slice(0, 80)}`,
    );
    return null;
  }
}

export async function verifyNode(state) {
  console.log("🔗 Auditing every claim against the sources...");

  const sentenceList = splitSentences(state.summary);
  if (sentenceList.length === 0) {
    throw new Error(
      "The report is empty or has no sentences to audit, so nothing was saved.",
    );
  }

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
use verdict "unsupported".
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
  const audit = await runAudit(prompt, sentenceList.length);

  if (!audit) {
    return {
      claims: [],
      finalAnswer:
        state.summary +
        "\n\n⚠️ NOT VERIFIED: the claim audit failed, so treat this report with care.",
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
      verdict: item.verdict,
      source_url: item.source_url,
      quote: item.quote,
      note: item.verdict === "contradicted" ? reason : "",
    });
  });

  // Check 3 (second model): only claims that passed so far are checked for meaning.
  const toJudge = claims.filter((c) => c.verdict === "supported");

  if (toJudge.length > 0) {
    console.log("🧠 Checking that each quote really says its claim...");
    const answers = await judgeClaims(toJudge);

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

  const supported = claims.filter((c) => c.verdict === "supported").length;
  const contradicted = claims.filter((c) => c.verdict === "contradicted").length;
  const unsupported = claims.filter((c) => c.verdict === "unsupported").length;
  console.log(
    `   Audited ${claims.length} claim(s): ${supported} supported, ${contradicted} contradicted, ${unsupported} unsupported`,
  );

  return {
    claims,
    finalAnswer: state.summary + "\n\n" + formatAudit(claims),
  };
}
