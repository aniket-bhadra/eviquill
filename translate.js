import { z } from "zod";
import { callLLM } from "./llmCall.js";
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

// A plan is usable only if it has at least one query.
const hasQueries = (plan) => plan && plan.queries && plan.queries.length > 0;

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

  try {
    const plan = await callLLM(mainPlanner, backupPlanner, prompt, hasQueries);

    plan.queries.forEach((q) =>
      console.log(`   • ${q.perspective}: "${q.query}"`),
    );
    return { queries: plan.queries };
  } catch (error) {
    // Both models failed: search with the question as-is.
    console.log(
      `   ⚠️  Planning failed (${String(error.message).slice(0, 80)}). Using the question as-is.`,
    );
    return {
      queries: [{ perspective: "General evidence", query: state.question }],
    };
  }
}
