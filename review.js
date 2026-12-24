// Human review after every search: show the sources and let the user:
//   Enter = continue, b = block domains, a = add search queries.
// reviewNode pauses with LangGraph interrupt(); runResearch asks and resumes it.

import readlineSync from "readline-sync";
import { interrupt } from "@langchain/langgraph";
import { MAX_USER_QUERIES } from "./config.js";
import { isBlockedUrl, normalizeDomain } from "./search.js";

function domainOf(url) {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return "";
  }
}

// Split comma/space-separated input into clean, unique domain names.
export function parseDomains(text) {
  const raw = Array.isArray(text) ? text : String(text ?? "").split(/[\s,;]+/);
  const domains = raw.map(normalizeDomain).filter(Boolean);
  return [...new Set(domains)];
}

// Split comma/semicolon/newline-separated input into search queries.
export function parseQueries(text) {
  const raw = Array.isArray(text)
    ? text
    : String(text ?? "").split(/[,\n;]+/);
  return [...new Set(raw.map((q) => String(q).trim()).filter(Boolean))];
}

// What the human sees when the graph pauses after a search.
export function buildReviewRequest(state) {
  return {
    round: Math.max(1, state.attempts ?? 1),
    queries: state.lastQueries ?? [],
    sources: (state.results ?? []).map((r, i) => ({
      n: i + 1,
      title: r.title || "Untitled",
      url: r.url,
      domain: domainOf(r.url),
      perspective: r.perspective || "",
    })),
    blockedDomains: state.userBlocked ?? [],
    notice: state.reviewNotice || "",
  };
}

// Apply the human's answer in the graph state.
export function applyReviewDecision(state, decision) {
  const action = String(decision?.action || "continue").toLowerCase();
  const results = state.results ?? [];
  const notes = state.notes ?? [];

  if (action === "continue" || action === "c") {
    if (results.length === 0) {
      return {
        reviewAction: "review",
        reviewNotice: "No sources left. Type a to add search queries first.",
      };
    }
    return { reviewAction: "continue", reviewNotice: "", extraQueries: [] };
  }

  if (action === "block" || action === "b") {
    const domains = parseDomains(decision?.domains);
    if (domains.length === 0) {
      return {
        reviewAction: "review",
        reviewNotice:
          "No valid domain entered (example: example.com). Nothing was blocked.",
      };
    }

    const userBlocked = [...new Set([...(state.userBlocked ?? []), ...domains])];
    const kept = results.filter((r) => !isBlockedUrl(r.url, userBlocked));
    const removed = results.length - kept.length;

    // Notes from removed sources must go too, otherwise the report could still
    // use a site the user blocked.
    const keptUrls = new Set(kept.map((r) => r.url));
    const keptNotes = notes.filter((n) => keptUrls.has(n.url));

    return {
      userBlocked,
      results: kept,
      notes: keptNotes,
      reviewAction: "review",
      reviewNotice:
        removed > 0
          ? `Blocked ${domains.join(", ")}. Removed ${removed} source(s).`
          : `Blocked ${domains.join(", ")}. No current sources matched; future searches will skip them.`,
    };
  }

  if (action === "add" || action === "a") {
    const queries = parseQueries(decision?.queries).slice(0, MAX_USER_QUERIES);
    if (queries.length === 0) {
      return {
        reviewAction: "review",
        reviewNotice:
          "No query entered. Type a and enter one or more search queries.",
      };
    }
    return {
      extraQueries: queries,
      reviewAction: "search",
      reviewNotice: "",
    };
  }

  return {
    reviewAction: "review",
    reviewNotice: `Unknown choice "${action}". Press Enter, b, or a.`,
  };
}

// LangGraph node: pause for human review, then route based on the answer.
export async function reviewNode(state) {
  const request = buildReviewRequest(state);
  const decision = interrupt(request);
  return applyReviewDecision(state, decision);
}

// CLI prompt for one review pause.
export function askHumanForReview(request) {
  console.log(`\n${"─".repeat(50)}`);
  console.log(`👀 Search review — round ${request.round}`);
  if (request.notice) console.log(`   ${request.notice}`);
  if (request.blockedDomains?.length) {
    console.log(`   Blocked domains: ${request.blockedDomains.join(", ")}`);
  }

  if (request.queries?.length) {
    console.log("   Latest search queries:");
    request.queries.forEach((q) => console.log(`     • ${q}`));
  }

  if (request.sources?.length) {
    console.log(`   Sources (${request.sources.length}):`);
    request.sources.forEach((s) => {
      const title =
        s.title.length > 100 ? `${s.title.slice(0, 97)}...` : s.title;
      console.log(`     ${s.n}. ${title} — ${s.domain}`);
      console.log(`        ${s.url}`);
    });
  } else {
    console.log("   Sources: none");
  }

  while (true) {
    const answer = readlineSync
      .question(
        "\nAre you happy with these results? (Enter = continue, b = block sites, a = add queries): ",
      )
      .trim()
      .toLowerCase();

    if (!answer || answer === "c" || answer === "continue") {
      return { action: "continue" };
    }

    if (answer === "b" || answer === "block") {
      const domains = readlineSync
        .question(
          "Block which sites/domains? (comma-separated, e.g. example.com, badsite.org): ",
        )
        .trim();
      return { action: "block", domains };
    }

    if (answer === "a" || answer === "add") {
      const raw = readlineSync
        .question("Add extra search queries (comma-separated): ")
        .trim();
      const queries = parseQueries(raw);
      if (queries.length > MAX_USER_QUERIES) {
        console.log(
          `   Only the first ${MAX_USER_QUERIES} extra queries will be used.`,
        );
      }
      return {
        action: "add",
        queries: queries.slice(0, MAX_USER_QUERIES).join(", "),
      };
    }

    console.log("Please press Enter, or type b (block sites) or a (add queries).");
  }
}
