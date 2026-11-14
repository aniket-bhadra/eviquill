import { z } from "zod";
import { callOne } from "./llmCall.js";
import { translatorModel, translatorBackup } from "./model.js";

// The LLM must answer in this shape: a list of English search queries.
const PlanSchema = z.object({
  queries: z
    .array(
      z.object({
        perspective: z
          .string()
          .describe(
            "exactly one of: General evidence, Supporting evidence, Opposing evidence",
          ),
        query: z.string().describe("a short English web search query"),
      }),
    )
    .describe("exactly 3 queries: one general, one supporting, one opposing"),
});

// Gemma needs method "functionCalling" for structured output.
const mainPlanner = translatorModel.withStructuredOutput(PlanSchema, {
  name: "search_plan",
  method: "functionCalling",
});
const backupPlanner = translatorBackup.withStructuredOutput(PlanSchema, {
  name: "search_plan",
});

// Turns the user's question into 3 search queries, one for each perspective.
export async function translateNode(state) {
  console.log("🌐 Planning the search queries...");

  const prompt = `
The user asked a research question.

Write 3 short English web search queries for it:
1. General evidence: neutral, answers the question directly
2. Supporting evidence: finds evidence that supports the main claim
3. Opposing evidence: finds criticism, counterarguments, or limitations

Keep names and technical terms from the question.

QUESTION:
${state.question}
`;

  // Try the main planner, then the backup.
  // An empty answer counts as a failure too.
  let plan = null;
  for (const planner of [mainPlanner, backupPlanner]) {
    try {
      const result = await callOne(planner, prompt);
      if (result && result.queries && result.queries.length > 0) {
        plan = result;
        break;
      }
      console.log(
        "   ⚠️  Planner gave an empty answer. Trying the next model...",
      );
    } catch (error) {
      console.log(
        `   ⚠️  Planner failed: ${String(error.message).slice(0, 80)}`,
      );
    }
  }

  // Both failed: search with the question as-is.
  if (!plan) {
    console.log("   ⚠️  Planning failed, using the question as-is.");
    return {
      queries: [{ perspective: "General evidence", query: state.question }],
    };
  }

  plan.queries.forEach((q) =>
    console.log(`   • ${q.perspective}: "${q.query}"`),
  );

  return { queries: plan.queries };
}
