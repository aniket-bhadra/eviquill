// Builds the LangGraph research agent:
//   search -> summarize -> critique -> (back to search if not good enough, max 2 retries) -> finish
import { Annotation, StateGraph, START, END } from "@langchain/langgraph";
import { searchNode } from "./search.js";
import { summarizeNode } from "./summarize.js";
import { critiqueNode } from "./critique.js";

// The shared state that flows through the graph.
// Every channel just keeps the last value a node set. No reducers needed.
const ResearchState = Annotation.Root({
  question: Annotation(),   // the question the user asked
  query: Annotation(),      // the current search query
  results: Annotation(),    // the search results (array)
  summary: Annotation(),    // the latest summary
  goodEnough: Annotation(), // true when the critique says the summary is fine
  betterQuery: Annotation(),// a better query suggested by the critique
  attempts: Annotation(),   // how many searches we have done
});

// After critique this decides where to go next.
// We allow a total of 3 searches = 1 normal + max 2 retries.
function routeAfterCritique(state) {
  if (state.goodEnough || state.attempts >= 3) {
    return "finish";
  }
  // Not good enough yet and we still have retries left -> search again.
  // searchNode will use state.query, which the critique already updated.
  return "search";
}

const graph = new StateGraph(ResearchState);

graph.addNode("search", searchNode);
graph.addNode("summarize", summarizeNode);
graph.addNode("critique", critiqueNode);

graph.addEdge(START, "search");
graph.addEdge("search", "summarize");
graph.addEdge("summarize", "critique");
graph.addConditionalEdges("critique", routeAfterCritique, {
  search: "search",
  finish: END,
});

const app = graph.compile();

// The only function index.js needs.
export async function runResearch(question) {
  const result = await app.invoke({
    question,
    query: question, // start by searching with the question itself
    attempts: 0,
  });

  console.log("\n📄 FINAL ANSWER");
  console.log("=".repeat(40));
  console.log(result.summary);

  return result.summary;
}