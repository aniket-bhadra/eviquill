// The critique node: checks if the summary is good enough, and if not,
// suggests a better search query to try next time.
import { z } from "zod";
import { model } from "./model.js";

// Ask Gemini to always answer as this exact JSON shape:
// { good_enough: true/false, better_query: "some string" }
const critiqueModel = model.withStructuredOutput(
  z.object({
    good_enough: z.boolean().describe("true if the summary fully answers the question"),
    better_query: z.string().describe("a better search query, or empty string if good_enough"),
  }),

  //used to name the internal tool schema sent to the model API.
  { name: "critique_output" }
);

//Schema .describe() text gets sent to the model as part of the tool/function schema, so the model reads that description and follows it.

export async function critiqueNode(state) {
  console.log("🔍 Checking if the summary is good enough...");

  const prompt = `
Evaluate whether the summary below fully answers the question.

QUESTION:
${state.question}

SUMMARY:
${state.summary}

If the summary answers the question well, set good_enough to true.
If not, set good_enough to false and set better_query to a better search query that would help.`;

  const output = await critiqueModel.invoke(prompt);

  if (output.good_enough) {
    console.log("   ✅ Good enough, moving to the final answer.");
  } else {
    console.log(`   🔄 Not good enough, retrying with: "${output.better_query}"`);
  }

  // Save the better query as the next search query.
  // (Only used when the graph decides to loop back to search.)
  return {
    goodEnough: output.good_enough,
    betterQuery: output.better_query,
    query: output.better_query,
  };
}