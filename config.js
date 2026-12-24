// Simple knobs for the research pipeline.
// Defaults are chosen to fit low/free-tier API limits (Groq free tier is
// 10 requests/min and 8K tokens/min per model).

export const MAX_SEARCH_ROUNDS = 3; // total search rounds (1 planned + up to 2 retries)
export const MAX_SUB_QUESTIONS = 5; // most sub-questions kept from the planner
export const MAX_QUERIES = 4; // most planned queries searched in round 1
export const SEARCH_RESULTS_PER_QUERY = 5; // asked from Tavily (some get blocked)
export const KEEP_PER_QUERY = 2; // kept per query after the blocklist
export const MAX_RETRY_QUERIES = 2; // critic suggestions used in retry rounds
export const MAX_USER_QUERIES = 4; // extra queries one human review can add

export const MAX_PAGE_CHARS = 5000; // clean text kept from each full page
export const READ_BATCH_SIZE = 4; // pages fetched at the same time
export const PAGE_FETCH_TIMEOUT_MS = 12000; // give up on a slow page after this

export const MAX_NOTES_PER_SOURCE = 3; // evidence notes kept per source
export const NOTES_BATCH_SIZE = 2; // sources processed by the LLM at the same time
