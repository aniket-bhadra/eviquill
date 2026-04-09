// The search node: asks the Tavily API for the top 5 results for a query.
export async function searchWeb(query) {
  const response = await fetch("https://api.tavily.com/search", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      api_key: process.env.TAVILY_API_KEY,
      query,
      max_results: 5,
    }),
  });
  const data = await response.json();
  return data.results ?? [];
}

// LangGraph node. Receives the shared state, returns what it wants to update.
export async function searchNode(state) {
  console.log(`\n🔎 Searching (attempt ${state.attempts + 1}): "${state.query}"`);
  const results = await searchWeb(state.query);
  console.log(`   Found ${results.length} results`);
  return {
    results,
    attempts: state.attempts + 1, // count every search -- used to limit retries
  };
}