import { z } from "zod";
import { critiqueModel } from "./model.js";

// Expected structured output from the critic.
const structuredCritiqueModel = critiqueModel.withStructuredOutput(
  z.object({
    good_enough: z.boolean(),
    better_query: z.string(),
  }),
  { name: "critique_output" },
);

export async function critiqueNode(state) {
  console.log("🔍 Evaluating the research...");

  const resultsText = state.results
    .map(
      (result) =>
        `Title: ${result.title}
Perspective: ${result.perspective}
Content: ${result.content}
URL: ${result.url}`,
    )
    .join("\n\n");

  const prompt = `
Evaluate whether the research report adequately answers the question.

Check:
- Does it answer the original question?
- Does it consider supporting and opposing evidence?
- Are important claims supported by the supplied sources?
- Is important evidence missing?

If the report is sufficient:
good_enough = true
better_query = ""

Otherwise:
good_enough = false
better_query = a focused English search query targeting missing evidence.

ORIGINAL QUESTION:
${state.question}

REPORT:
${state.summary}

SEARCH RESULTS:
${resultsText}
`;

  try {
    const output = await structuredCritiqueModel.invoke(prompt);

    if (output.good_enough) {
      console.log("   ✅ Research is sufficient.");
    } else {
      console.log(`   🔄 More research: "${output.better_query}"`);
    }

    return {
      goodEnough: output.good_enough,
      betterQuery: output.better_query,
      query: output.better_query || state.query,
    };
  } catch (error) {
    console.error("Critique failed:", error.message);
    throw error;
  }
}
