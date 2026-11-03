import { verifierModel } from "./model.js";

// Verify important claims against the supplied source content.
export async function verifyNode(state) {
  console.log("🔗 Verifying research citations...");

  const sources = state.results
    .map(
      (result, index) =>
        `${index + 1}. ${result.title}
Content: ${result.content}
URL: ${result.url}`,
    )
    .join("\n\n");

  const prompt = `
You are a research report verification assistant.

Check the report against the supplied source content.

Requirements:
- Preserve the original question's language.
- Check whether important factual claims are supported.
- Keep Markdown citations using only supplied URLs.
- Remove or qualify unsupported claims.
- Never invent sources or URLs.
- Preserve relevant disagreements between sources.
- Explain important evidence limitations.
- Return only the corrected research report.

ORIGINAL QUESTION:
${state.question}

RESEARCH REPORT:
${state.summary}

SOURCE MATERIAL:
${sources}
`;

  try {
    const response = await verifierModel.invoke(prompt);

    return {
      finalAnswer: String(response.content),
    };
  } catch (error) {
    console.error("Citation verification failed:", error.message);

    // Keep the existing report if verification is unavailable.
    return {
      finalAnswer: state.summary,
    };
  }
}
