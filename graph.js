// Flow:
// translate -> search -> summarize -> critique
//                ^                       |
//                |------ retry ----------|   (max 3 searches)
//                                        |
//                                     verify (claim audit) -> END

import { Annotation, StateGraph, START, END } from "@langchain/langgraph";

import { translateNode } from "./translate.js";
import { searchNode } from "./search.js";
import { summarizeNode } from "./summarize.js";
import { critiqueNode } from "./critique.js";
import { verifyNode } from "./verify.js";
import { saveReport } from "./report.js";

// Shared state passed between nodes.
const ResearchState = Annotation.Root({
  question: Annotation(), // original question, any language
  queries: Annotation(), // the 3 planned English queries
  results: Annotation(), // all sources collected so far
  summary: Annotation(), // the report written by the LLM
  claims: Annotation(), // audited claims (verdict + quote)
  finalAnswer: Annotation(), // report + claim audit
  goodEnough: Annotation(), // critic approves?
  betterQuery: Annotation(), // query for missing evidence
  attempts: Annotation(), // search rounds done
});

// After critique: audit if done, search again if not (max 3 rounds).
function routeAfterCritique(state) {
  if (state.goodEnough || state.attempts >= 3 || !state.betterQuery) {
    return "verify";
  }
  return "search";
}

const graph = new StateGraph(ResearchState);

graph.addNode("translate", translateNode);
graph.addNode("search", searchNode);
graph.addNode("summarize", summarizeNode);
graph.addNode("critique", critiqueNode);
graph.addNode("verify", verifyNode);

graph.addEdge(START, "translate");
graph.addEdge("translate", "search");
graph.addEdge("search", "summarize");
graph.addEdge("summarize", "critique");

graph.addConditionalEdges("critique", routeAfterCritique, {
  search: "search",
  verify: "verify",
});

graph.addEdge("verify", END);

const app = graph.compile();

// The only function index.js needs.
export async function runResearch(question) {
  const result = await app.invoke({
    question,
    queries: [],
    results: [],
    claims: [],
    attempts: 0,
  });

  console.log("\n📄 FINAL RESEARCH REPORT");
  console.log("=".repeat(40));
  console.log(result.finalAnswer);

  const file = saveReport(
    question,
    result.finalAnswer,
    result.claims,
    result.results,
  );
  console.log(`\n💾 Saved to ${file}`);

  return result.finalAnswer;
}
