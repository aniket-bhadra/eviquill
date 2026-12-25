// Human review after every search: show the sources and let the user:
//   Enter = continue, b = block domains, a = add search queries.
// reviewNode pauses with LangGraph interrupt(); runResearch asks and resumes it.

import { interrupt } from "@langchain/langgraph";
import { select, text, isCancel, cancel } from "@clack/prompts";
import { MAX_USER_QUERIES } from "./config.js";
import { isBlockedUrl, normalizeDomain } from "./search.js";
import {
  section,
  line,
  info,
  warn,
  panel,
  panelWidth,
  panelInnerWidth,
  wrapLine,
  color as pc,
} from "./ui.js";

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
        reviewNotice:
          "No sources left. Pick 'Add extra search queries' first.",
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
          "No query entered. Pick 'Add extra search queries' and enter one or more queries.",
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
    reviewNotice: `Unknown choice "${action}". Please pick an option from the menu.`,
  };
}

// LangGraph node: pause for human review, then route based on the answer.
export async function reviewNode(state) {
  const request = buildReviewRequest(state);
  const decision = interrupt(request);
  return applyReviewDecision(state, decision);
}

// CLI prompt for one review pause.
export async function askHumanForReview(request) {
  section(`YOUR REVIEW - SEARCH ROUND ${request.round}`);

  if (request.notice) info(request.notice);

  const inner = panelInnerWidth();
  const lines = [];
  if (request.blockedDomains?.length) {
    lines.push(pc.bold("Blocked domains"));
    request.blockedDomains.forEach((d) => {
      lines.push(...wrapLine(`- ${d}`, inner, "  ", "    "));
    });
    lines.push("");
  }

  if (request.queries?.length) {
    lines.push(pc.bold("Latest search queries"));
    request.queries.forEach((q) => {
      lines.push(...wrapLine(`- ${q}`, inner, "  ", "    "));
    });
    lines.push("");
  }

  if (request.sources?.length) {
    lines.push(pc.bold(`Sources (${request.sources.length})`));
    request.sources.forEach((s, i) => {
      const title = String(s.title || "Untitled").replace(/\s+/g, " ").trim();
      lines.push(...wrapLine(`${s.n}. ${title}`, inner, "", "   "));
      lines.push(
        ...wrapLine(`${s.domain} - ${s.url}`, inner, "   ", "      "),
      );
      if (i < request.sources.length - 1) lines.push("");
    });
  } else {
    warn("No sources yet.");
  }

  if (lines.length > 0) {
    console.log("");
    console.log(panel(lines.join("\n"), { width: panelWidth() }));
  }
  console.log("");
  line(pc.dim("Use the arrow keys to pick an option, then press Enter."));
  console.log("");

  while (true) {
    const action = await select({
      message: `Are you happy with these results? (round ${request.round})`,
      showInstructions: false,
      options: [
        {
          value: "continue",
          label: "Continue",
          hint: "read the pages and write the report",
        },
        {
          value: "block",
          label: "Block sites/domains",
          hint: "remove sources you do not trust",
        },
        {
          value: "add",
          label: "Add extra search queries",
          hint: "search more before reading",
        },
      ],
    });

    if (isCancel(action)) {
      cancel("Research cancelled.");
      return { action: "cancel" };
    }

    if (action === "continue") {
      return { action: "continue" };
    }

    if (action === "block") {
      const domains = await text({
        message: "Block which sites/domains? (comma-separated)",
        placeholder: "example.com, badsite.org",
      });
      if (isCancel(domains)) continue;
      return { action: "block", domains: String(domains).trim() };
    }

    if (action === "add") {
      const raw = await text({
        message: "Add extra search queries (comma-separated)",
        placeholder: "e.g. latest AI hiring trends 2026",
      });
      if (isCancel(raw)) continue;
      const queries = parseQueries(raw);
      if (queries.length > MAX_USER_QUERIES) {
        info(`Only the first ${MAX_USER_QUERIES} extra queries will be used.`);
      }
      return {
        action: "add",
        queries: queries.slice(0, MAX_USER_QUERIES).join(", "),
      };
    }
  }
}
