// false = use Tavily's short snippet (safe, works now)
// true  = ask Tavily for full page text, cut to MAX_CHARS
//         (field name "include_raw_content" is from memory, check Tavily docs first)
const USE_FULL_PAGE = false;
const MAX_CHARS = 1500;

import { KEEP_PER_QUERY, SEARCH_RESULTS_PER_QUERY } from "./config.js";
import { section, line, bullet, success, warn, withSpinner } from "./ui.js";

// Minimal default blocklist: only sites that make no sense for text research.
// Everything else can be blocked by the human at the review step.
export const DEFAULT_BLOCKED = [
  "youtube.com",
  "youtu.be",
  "studocu.com",
  "docsity.com",
];

function hostnameOf(url) {
  try {
    return new URL(url).hostname
      .toLowerCase()
      .replace(/\.$/, "")
      .replace(/^www\./, "");
  } catch {
    return "";
  }
}

// Turn "https://www.Example.com/page" or "example.com" into "example.com".
export function normalizeDomain(input) {
  let value = String(input ?? "").trim().toLowerCase();
  if (!value) return "";

  value = value.replace(/^\*\./, ""); // allow "*.example.com"
  if (!/^[a-z][a-z0-9+.-]*:\/\//.test(value)) value = `https://${value}`;

  try {
    const url = new URL(value);
    if (url.protocol !== "http:" && url.protocol !== "https:") return "";
    const host = hostnameOf(url.href);
    if (!host || !host.includes(".") || !/^[a-z0-9.-]+$/.test(host)) return "";
    if (host.startsWith(".") || host.endsWith(".") || host.includes("..")) return "";
    return host;
  } catch {
    return "";
  }
}

// True if the URL is on a default blocked domain or one the user blocked.
export function isBlockedUrl(url, extraDomains = []) {
  const host = hostnameOf(url);
  if (!host) return false;

  const domains = [...DEFAULT_BLOCKED, ...extraDomains]
    .map(normalizeDomain)
    .filter(Boolean);

  return domains.some(
    (domain) => host === domain || host.endsWith(`.${domain}`),
  );
}

// Search Tavily for one query.
export async function searchWeb(query, perspective, blockedDomains = []) {
  const response = await fetch("https://api.tavily.com/search", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      api_key: process.env.TAVILY_API_KEY,
      query,
      max_results: SEARCH_RESULTS_PER_QUERY, // ask for extra, because some will be blocked
      include_raw_content: USE_FULL_PAGE,
    }),
  });

  if (!response.ok) {
    throw new Error(`Tavily search failed: ${response.status}`);
  }

  const data = await response.json();

  // Drop blocked sites, keep the first KEEP_PER_QUERY.
  // "text" is the search snippet; read.js replaces it with full page text later.
  return (data.results ?? [])
    .filter((r) => !isBlockedUrl(r.url, blockedDomains))
    .slice(0, KEEP_PER_QUERY)
    .map((r) => ({
      title: r.title,
      url: r.url,
      perspective,
      text:
        USE_FULL_PAGE && r.raw_content
          ? r.raw_content.slice(0, MAX_CHARS)
          : r.content,
    }));
}

// LangGraph search node.
export async function searchNode(state) {
  const extraQueries = (state.extraQueries ?? [])
    .map((q) => String(q).trim())
    .filter(Boolean);
  const isExtra = extraQueries.length > 0;

  // Extra queries added during human review run without using a critic round.
  // Round 1 uses the planned queries; retry rounds use the critic's queries.
  let searches;
  if (isExtra) {
    searches = extraQueries.map((query) => ({
      perspective: "Your extra search",
      query,
    }));
  } else if (state.attempts === 0) {
    searches = state.queries ?? [];
  } else {
    searches = (state.betterQueries ?? []).map((query) => ({
      perspective: "Missing evidence",
      query,
    }));
  }

  const round = isExtra ? Math.max(1, state.attempts) : state.attempts + 1;
  section(
    `SEARCHING - ROUND ${round}${isExtra ? " (EXTRA QUERIES)" : ""}`,
  );
  line(
    isExtra
      ? "Running your extra queries:"
      : state.attempts === 0
        ? "Running the planned queries:"
        : "Searching for missing evidence:",
  );
  searches.forEach((s) => bullet(`"${s.query}"`));
  console.log("");

  // allSettled: if one search fails, the others still work.
  const settled = await withSpinner(
    `Searching ${searches.length} quer${searches.length === 1 ? "y" : "ies"}...`,
    () =>
      Promise.allSettled(
        searches.map((s) =>
          searchWeb(s.query, s.perspective, state.userBlocked ?? []),
        ),
      ),
  );

  const newResults = [];
  let failed = 0;
  settled.forEach((item, i) => {
    if (item.status === "fulfilled") {
      newResults.push(...item.value);
    } else {
      failed++;
      warn(`"${searches[i].query}" failed: ${item.reason.message}`);
    }
  });

  // No sources yet and every request failed: stop with a clear error.
  if (
    newResults.length === 0 &&
    state.results.length === 0 &&
    searches.length > 0 &&
    failed === settled.length
  ) {
    throw new Error(
      "All searches failed. Check TAVILY_API_KEY and your internet.",
    );
  }

  // Keep old results, remove duplicate URLs.
  // Old results come first so we keep their fullText/notesDone fields.
  const oldUrls = new Set(state.results.map((r) => r.url));
  const uniqueByUrl = new Map();
  for (const result of [...state.results, ...newResults]) {
    if (!uniqueByUrl.has(result.url)) uniqueByUrl.set(result.url, result);
  }
  const unique = [...uniqueByUrl.values()];
  const added = unique.filter((r) => !oldUrls.has(r.url)).length;

  success(
    `Found ${unique.length} unique source(s) - ${added} new this round`,
  );

  return {
    results: unique,
    attempts: isExtra ? state.attempts : state.attempts + 1,
    extraQueries: [],
    lastQueries: searches.map((s) => s.query),
    reviewNotice: isExtra
      ? `Added ${added} new source(s) from ${searches.length} extra query(ies).`
      : `Round ${round}: added ${added} new source(s) (${unique.length} total).`,
  };
}
