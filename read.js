// Reads the full text of each found page (instead of using only the search snippet).
// Pure code: no LLM here. If a page cannot be read, we fall back to its snippet.

import { Readability } from "@mozilla/readability";
import { JSDOM } from "jsdom";

import {
  MAX_PAGE_CHARS,
  PAGE_FETCH_TIMEOUT_MS,
  READ_BATCH_SIZE,
} from "./config.js";
import { section, line, success, withSpinner } from "./ui.js";

// Turn raw HTML into clean article text. Returns "" if nothing usable is found.
function extractText(html) {
  const dom = new JSDOM(html);
  try {
    const reader = new Readability(dom.window.document);
    const article = reader.parse();
    const text = (article?.textContent || "").replace(/\s+/g, " ").trim();
    if (text) return text;

    // Readability found nothing (short or unusual page): strip tags by hand.
    const document = dom.window.document;
    document.querySelectorAll("script, style, noscript, nav, footer, header").forEach((el) => el.remove());
    return (document.body?.textContent || "").replace(/\s+/g, " ").trim();
  } finally {
    dom.window.close();
  }
}

// Fetch one page and return its clean text.
async function fetchPage(url) {
  const response = await fetch(url, {
    redirect: "follow",
    signal: AbortSignal.timeout(PAGE_FETCH_TIMEOUT_MS),
    headers: {
      "User-Agent": "Mozilla/5.0 (compatible; ResearchAgent/2.0)",
      Accept: "text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.5",
    },
  });

  if (!response.ok) throw new Error(`HTTP ${response.status}`);

  const type = (response.headers.get("content-type") || "").toLowerCase();
  if (!/text\/html|application\/xhtml\+xml|text\/plain/.test(type)) {
    throw new Error(`not a text page (${type.split(";")[0] || "unknown"})`);
  }

  const raw = await response.text();
  const text = /text\/plain/.test(type)
    ? raw.replace(/\s+/g, " ").trim()
    : extractText(raw);

  if (text.length < 200) throw new Error("page text too short");
  return text.slice(0, MAX_PAGE_CHARS);
}

// LangGraph node: read full text for results that have not been read yet.
// Adds `fullText` to each result. On failure, `fullText` falls back to the snippet.
export async function readNode(state) {
  const need = state.results.filter(
    (r) => r.fullText === undefined && /^https?:\/\//i.test(r.url),
  );
  if (need.length === 0) return {};

  section("READING FULL PAGES");
  line(`Fetching ${need.length} page(s) in full...`);

  const fullTexts = new Map();
  let pagesRead = 0;

  await withSpinner(`Reading ${need.length} page(s)...`, async () => {
    for (let i = 0; i < need.length; i += READ_BATCH_SIZE) {
      const batch = need.slice(i, i + READ_BATCH_SIZE);
      const settled = await Promise.allSettled(
        batch.map(async (source) => ({
          url: source.url,
          text: await fetchPage(source.url),
        })),
      );

      settled.forEach((item, index) => {
        const source = batch[index];
        if (item.status === "fulfilled") {
          fullTexts.set(source.url, item.value.text);
          pagesRead++;
        } else {
          fullTexts.set(source.url, source.text);
        }
      });
    }
  });

  const fallbackCount = need.length - pagesRead;
  success(
    `Read ${pagesRead}/${need.length} page(s) in full` +
      (fallbackCount > 0
        ? ` - ${fallbackCount} fell back to search snippets`
        : ""),
  );

  return {
    results: state.results.map((r) =>
      fullTexts.has(r.url) ? { ...r, fullText: fullTexts.get(r.url) } : r,
    ),
  };
}
