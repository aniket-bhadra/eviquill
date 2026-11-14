// false = use Tavily's short snippet (safe, works now)
// true  = ask Tavily for full page text, cut to MAX_CHARS
//         (field name "include_raw_content" is from memory, check Tavily docs first)
const USE_FULL_PAGE = false;
const MAX_CHARS = 1500;

// Sources we never use: videos, student uploads, blogs, social posts.
const BLOCKED = [
  "youtube.com",
  "youtu.be",
  "studocu.com",
  "docsity.com",
  "medium.com",
  "quora.com",
  "reddit.com",
  "facebook.com",
  "tiktok.com",
  "instagram.com",
];

function isBlocked(url) {
  return BLOCKED.some((domain) => url.includes(domain));
}

// Search Tavily for one query.
export async function searchWeb(query, perspective) {
  const response = await fetch("https://api.tavily.com/search", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      api_key: process.env.TAVILY_API_KEY,
      query,
      max_results: 5, // ask for extra, because some will be blocked
      include_raw_content: USE_FULL_PAGE,
    }),
  });

  if (!response.ok) {
    throw new Error(`Tavily search failed: ${response.status}`);
  }

  const data = await response.json();

  // Drop blocked sites, keep the first 3.
  // "text" is the text every later node reads and the quote checker uses.
  return (data.results ?? [])
    .filter((r) => !isBlocked(r.url))
    .slice(0, 3)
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
  console.log(`\n🔎 Searching (round ${state.attempts + 1})`);

  // Round 1: the 3 planned queries.
  // Retry rounds: one query from the critic, aimed at the missing evidence.
  const searches =
    state.attempts === 0
      ? state.queries
      : [{ perspective: "Missing evidence", query: state.betterQuery }];

  // allSettled: if one search fails, the others still work.
  const settled = await Promise.allSettled(
    searches.map((s) => searchWeb(s.query, s.perspective)),
  );

  const newResults = [];
  settled.forEach((item, i) => {
    if (item.status === "fulfilled") {
      newResults.push(...item.value);
    } else {
      console.log(
        `   ⚠️  "${searches[i].query}" failed: ${item.reason.message}`,
      );
    }
  });

  // First round and nothing found at all: stop with a clear error.
  if (newResults.length === 0 && state.results.length === 0) {
    throw new Error(
      "All searches failed. Check TAVILY_API_KEY and your internet.",
    );
  }

  // Keep old results, remove duplicate URLs.
  const all = [...state.results, ...newResults];
  const unique = [...new Map(all.map((r) => [r.url, r])).values()];

  console.log(`   Found ${unique.length} unique sources`);

  return { results: unique, attempts: state.attempts + 1 };
}

//blocklist because some sources in test runs weren’t real evidence: a YouTube Short, a student thesis on Docsity, and Studocu and Medium posts. The audit counted them as sources, so they made the report look more solid than it was.