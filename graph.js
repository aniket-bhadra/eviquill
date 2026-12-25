// Flow:
// translate -> search -> review (human) -> read -> notes -> summarize -> critique
//                ▲                                            |
//                |----------- retry (max 3 searches) ---------|
//                |                                            ▼
//                └─ review: block loops to review           verify (claim audit) -> END
//                           add queries -> search -> review

import { randomUUID } from "node:crypto";
import {
  Annotation,
  StateGraph,
  START,
  END,
  MemorySaver,
  Command,
} from "@langchain/langgraph";
import { MAX_SEARCH_ROUNDS } from "./config.js";

import { translateNode } from "./translate.js";
import { searchNode } from "./search.js";
import { reviewNode, askHumanForReview } from "./review.js";
import { readNode } from "./read.js";
import { notesNode } from "./notes.js";
import { summarizeNode } from "./summarize.js";
import { critiqueNode } from "./critique.js";
import { verifyNode } from "./verify.js";
import { saveReport, formatTerminalReport } from "./report.js";

// Shared state passed between nodes.
const ResearchState = Annotation.Root({
  question: Annotation(), // original question
  subQuestions: Annotation(), // sub-questions to answer
  queries: Annotation(), // the planned English search queries
  results: Annotation(), // all sources collected so far (with full text)
  notes: Annotation(), // evidence notes (fact + exact quote + url)
  summary: Annotation(), // the report written by the LLM
  claims: Annotation(), // audited claims (verdict + quote)
  finalAnswer: Annotation(), // report + claim audit
  goodEnough: Annotation(), // critic approves?
  betterQueries: Annotation(), // queries for missing evidence
  attempts: Annotation(), // search rounds done (extra human queries do not count)
  lastQueries: Annotation(), // queries from the latest search (shown in review)
  userBlocked: Annotation(), // domains the human blocked during this run
  extraQueries: Annotation(), // queries the human asked to add at review
  reviewAction: Annotation(), // continue | search | review
  reviewNotice: Annotation(), // short message shown at the next review
});

// After critique: audit if done, search again if not (max 3 rounds).
function routeAfterCritique(state) {
  if (
    state.goodEnough ||
    state.attempts >= MAX_SEARCH_ROUNDS ||
    !state.betterQueries ||
    state.betterQueries.length === 0
  ) {
    return "verify";
  }
  return "search";
}

// After human review: continue to reading, run extra queries, or ask again.
function routeAfterReview(state) {
  if (state.reviewAction === "continue") return "read";
  if (state.reviewAction === "search") return "search";
  return "review";
}

const graph = new StateGraph(ResearchState);

graph.addNode("translate", translateNode);
graph.addNode("search", searchNode);
graph.addNode("review", reviewNode);
graph.addNode("read", readNode);
graph.addNode("takeNotes", notesNode); // cannot be called "notes": state already has a notes field
graph.addNode("summarize", summarizeNode);
graph.addNode("critique", critiqueNode);
graph.addNode("verify", verifyNode);

graph.addEdge(START, "translate");
graph.addEdge("translate", "search");
graph.addEdge("search", "review");
graph.addConditionalEdges("review", routeAfterReview, {
  read: "read",
  search: "search",
  review: "review",
});
graph.addEdge("read", "takeNotes");
graph.addEdge("takeNotes", "summarize");
graph.addEdge("summarize", "critique");

graph.addConditionalEdges("critique", routeAfterCritique, {
  search: "search",
  verify: "verify",
});

graph.addEdge("verify", END);

// MemorySaver keeps the paused graph state between human review answers.
const app = graph.compile({ checkpointer: new MemorySaver() });

// Run one research question. When interactive is false (eval), every human
// review is answered automatically with "continue".
export async function runResearch(question, { interactive = true } = {}) {
  const config = { configurable: { thread_id: randomUUID() } };

  let result = await app.invoke(
    {
      question,
      subQuestions: [],
      queries: [],
      results: [],
      notes: [],
      claims: [],
      betterQueries: [],
      attempts: 0,
      lastQueries: [],
      userBlocked: [],
      extraQueries: [],
      reviewAction: "",
      reviewNotice: "",
    },
    config,
  );

  // Each pause is a human review request; ask and resume the same thread.
  while (result?.__interrupt__) {
    const request = result.__interrupt__[0]?.value ?? {};

    if (!interactive && (request.sources?.length ?? 0) === 0) {
      throw new Error(
        "No sources found. Try a different question or check TAVILY_API_KEY.",
      );
    }

    const decision = interactive
      ? await askHumanForReview(request)
      : { action: "continue" };

    if (decision?.action === "cancel") return "";

    result = await app.invoke(new Command({ resume: decision }), config);
  }

  const file = saveReport(
    question,
    result.summary,
    result.claims,
    result.results,
  );

  console.log(
    formatTerminalReport({
      question,
      summary: result.summary,
      claims: result.claims,
      results: result.results,
      file,
    }),
  );

  return result.finalAnswer;
}
