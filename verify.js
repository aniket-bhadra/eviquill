import { z } from "zod";
import { callLLM } from "./llmCall.js";
import { verifierModel, verifierBackup } from "./model.js";
import { formatAudit } from "./report.js";

// The verifier must list claims in this shape.
const AuditSchema = z.object({
  claims: z
    .array(
      z.object({
        claim: z
          .string()
          .describe("one important factual claim from the report"),
        verdict: z
          .enum(["supported", "contradicted", "unsupported"])
          .describe(
            "supported = a source says it; contradicted = a source says the opposite; unsupported = no source says it",
          ),
        source_url: z
          .string()
          .describe("URL of the source used, or empty string if unsupported"),
        quote: z
          .string()
          .describe(
            "words copied EXACTLY from that source, no changes, no '...'. Empty string if unsupported",
          ),
      }),
    )
    .describe("the 5 to 10 most important factual claims in the report"),
});

const mainVerifier = verifierModel.withStructuredOutput(AuditSchema, {
  name: "claim_audit",
});
const backupVerifier = verifierBackup.withStructuredOutput(AuditSchema, {
  name: "claim_audit",
});

// Make text easy to compare: lowercase, no quote marks, single spaces.
function clean(text) {
  return text.toLowerCase().replace(/["“”]/g, "").replace(/\s+/g, " ").trim();
}

// THE REAL CHECK (plain code, not an LLM):
// is this quote really inside the source text?
function quoteIsReal(quote, sourceText) {
  if (quote.length < 15) return false;
  return clean(sourceText).includes(clean(quote));
}

export async function verifyNode(state) {
  console.log("🔗 Auditing every claim against the sources...");

  const sourcesText = state.results
    .map((r, i) => `${i + 1}. ${r.title}\nText: ${r.text}\nURL: ${r.url}`)
    .join("\n\n");

  const prompt = `
You are a strict fact checker.

Take the most important factual claims from the REPORT.
For each claim, find it in the SOURCES and answer:
- verdict: supported, contradicted, or unsupported
- source_url: the URL of the source you used
- quote: words copied EXACTLY from that source (no changes, no "...")

If no source says it, use verdict "unsupported" and empty strings.
Never invent quotes or URLs.

REPORT:
${state.summary}

SOURCES:
${sourcesText}
`;

  try {
    const output = await callLLM(mainVerifier, backupVerifier, prompt);

    // Check every quote with code. A fake quote becomes "unsupported".
    const claims = output.claims.map((c) => {
      if (c.verdict === "unsupported") return { ...c, note: "" };

      const source = state.results.find((r) => r.url === c.source_url);
      if (!source || !quoteIsReal(c.quote, source.text)) {
        return {
          ...c,
          verdict: "unsupported",
          note: "quote not found in source",
        };
      }
      return { ...c, note: "" };
    });

    return {
      claims,
      finalAnswer: state.summary + "\n\n" + formatAudit(claims),
    };
  } catch (error) {
    console.error("Audit failed:", error.message);
    return {
      claims: [],
      finalAnswer:
        state.summary +
        "\n\n⚠️ NOT VERIFIED: the claim audit failed, so treat this report with care.",
    };
  }
}
