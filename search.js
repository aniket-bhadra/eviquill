// Search Tavily from different perspectives.
export async function searchWeb(query, perspective) {
  const response = await fetch("https://api.tavily.com/search", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      api_key: process.env.TAVILY_API_KEY,
      query,
      max_results: 3,

    }),
  });



  

  if (!response.ok) {
    throw new Error(`Tavily search failed: ${response.status}`);
  }

  const data = await response.json();

  return (data.results ?? []).map((result) => ({
    ...result,
    perspective,
  }));
}

// LangGraph search node.
export async function searchNode(state) {
  console.log(
    `\n🔎 Searching (attempt ${state.attempts + 1}): "${state.query}"`,
  );

  const searches = [
    {
      query: state.query,
      perspective: "General evidence",
    },
    {
      query: `${state.query} supporting evidence`,
      perspective: "Supporting evidence",
    },
    {
      query: `${state.query} criticism counterarguments limitations`,
      perspective: "Opposing evidence",
    },
  ];

  const searchResults = await Promise.all(
    searches.map(({ query, perspective }) => searchWeb(query, perspective)),
  );

  // Keep previous results and avoid duplicate URLs.
  const allResults = [...state.results, ...searchResults.flat()];

  const uniqueResults = [
    ...new Map(allResults.map((result) => [result.url, result])).values(),
  ];

  console.log(`   Found ${uniqueResults.length} unique results`);

  return {
    results: uniqueResults,
    attempts: state.attempts + 1,
  };
}
