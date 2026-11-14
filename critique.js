import { z } from "zod";
import { callLLM } from "./llmCall.js";
import { critiqueModel, critiqueBackup } from "./model.js";

// The critic must answer in this shape.
const CritiqueSchema = z.object({
  good_enough: z
    .boolean()
    .describe(
      "true only if the report fully answers the question with solid evidence",
    ),
  better_query: z
    .string()
    .describe(
      "an English search query for the missing evidence, or empty string if good_enough",
    ),
});

const mainCritic = critiqueModel.withStructuredOutput(CritiqueSchema, {
  name: "critique_output",
});
const backupCritic = critiqueBackup.withStructuredOutput(CritiqueSchema, {
  name: "critique_output",
  method: "functionCalling", // needed for Gemma
});

export async function critiqueNode(state) {
  console.log("🔍 Checking if the research is enough...");

  const sourcesText = state.results
    .map(
      (r, i) => `${i + 1}. ${r.title} (${r.perspective})\n${r.text}\n${r.url}`,
    )
    .join("\n\n");

  const prompt = `
Check if the report answers the question well.

Check:
- Does it answer the original question?
- Does it include supporting AND opposing evidence?
- Are the important claims backed by the sources?
- Is important evidence missing?

If it is good: good_enough = true, better_query = "".
If not: good_enough = false, better_query = a focused English search query for the missing evidence.

QUESTION:
${state.question}

REPORT:
${state.summary}

SOURCES:
${sourcesText}
`;

  const output = await callLLM(mainCritic, backupCritic, prompt);

  if (output.good_enough) {
    console.log("   ✅ Research is enough.");
  } else {
    console.log(
      `   🔄 Missing evidence. Next search: "${output.better_query}"`,
    );
  }

  return {
    goodEnough: output.good_enough,
    betterQuery: output.good_enough ? "" : output.better_query.trim(),
  };
}
