import { z } from "zod";
import { callLLM } from "./llmCall.js";
import { translatorModel, translatorBackup } from "./model.js";
import { MAX_QUERIES, MAX_SUB_QUESTIONS } from "./config.js";
import { section, line, bullet, warn, withSpinner, color as pc } from "./ui.js";

// The LLM must answer in this shape: sub-questions + English search queries.
const PlanSchema = z.object({
  sub_questions: z
    .array(z.string())
    .describe(
      "4 to 5 short sub-questions that together answer the user's question",
    ),
  queries: z
    .array(
      z.object({
        perspective: z
          .string()
          .describe(
            "exactly one of: General evidence, Supporting evidence, Opposing evidence, Additional angle",
          ),
        query: z.string().describe("a short English web search query"),
      }),
    )
    .describe("exactly 4 queries covering the sub-questions from different angles"),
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

// Keep the plan tidy even if the model ignores the "exactly 4" instruction.
function cleanPlan(plan, question) {
  const subQuestions = (plan.sub_questions ?? [])
    .map((q) => q.trim())
    .filter(Boolean)
    .slice(0, MAX_SUB_QUESTIONS);

  const queries = (plan.queries ?? [])
    .map((q) => ({
      perspective: (q.perspective || "General evidence").trim(),
      query: (q.query || "").trim(),
    }))
    .filter((q) => q.query.length > 0)
    .slice(0, MAX_QUERIES);

  if (subQuestions.length === 0) subQuestions.push(question);
  if (queries.length === 0)
    queries.push({ perspective: "General evidence", query: question });

  return { subQuestions, queries };
}

// Turns the user's question into sub-questions and search queries.
export async function translateNode(state) {
  section("PLANNING THE RESEARCH");
  line(`${pc.dim("Question:")} ${state.question}`);

  const prompt = `
The user asked a research question.

1. Break it into 4 to 5 short sub-questions that together give a full answer
   (include facts, causes, numbers, and both sides where relevant).
2. Write exactly 4 short English web search queries for it, each from a different angle:
   1. General evidence: neutral, answers the question directly
   2. Supporting evidence: finds evidence that supports the main claim
   3. Opposing evidence: finds criticism, counterarguments, or limitations
   4. Additional angle: recent data, a mechanism, or an important missing detail

Keep names and technical terms from the question.

QUESTION:
${state.question}
`;

  try {
    const plan = await withSpinner(
      "Planning sub-questions and search queries...",
      () => callLLM(mainPlanner, backupPlanner, prompt, hasQueries),
    );
    const cleaned = cleanPlan(plan, state.question);

    console.log("");
    line(pc.bold("Sub-questions"));
    cleaned.subQuestions.forEach((q, i) => bullet(`${i + 1}. ${q}`));
    console.log("");
    line(pc.bold("Search queries"));
    cleaned.queries.forEach((q) =>
      bullet(`${pc.cyan(q.perspective)} - "${q.query}"`),
    );
    return { subQuestions: cleaned.subQuestions, queries: cleaned.queries };
  } catch (error) {
    // Both models failed: search with the question as-is.
    console.log("");
    warn(
      `Planning failed (${String(error.message).slice(0, 80)}). Using the question as-is.`,
    );
    console.log("");
    line(pc.bold("Sub-questions"));
    bullet(`1. ${state.question}`);
    console.log("");
    line(pc.bold("Search queries"));
    bullet(`General evidence - "${state.question}"`);
    return {
      subQuestions: [state.question],
      queries: [{ perspective: "General evidence", query: state.question }],
    };
  }
}
