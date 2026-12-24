// All models live here. Every node picks its main and backup model(s) from this file.
import { ChatGoogleGenerativeAI } from "@langchain/google-genai";
import { ChatGroq } from "@langchain/groq";
import { ChatOpenAI } from "@langchain/openai";

// ---------- Google Gemini ----------
// (no temperature set on purpose: Gemini 3 models like their default)
export const geminiLite = new ChatGoogleGenerativeAI({
  model: "gemini-3.5-flash-lite",
  apiKey: process.env.GOOGLE_API_KEY,
  maxRetries: 0,
});

// ---------- Groq ----------
export const gptOss120b = new ChatGroq({
  model: "openai/gpt-oss-120b",
  apiKey: process.env.GROQ_API_KEY,
  temperature: 0,
  maxRetries: 0,
});

export const gptOss20b = new ChatGroq({
  model: "openai/gpt-oss-20b",
  apiKey: process.env.GROQ_API_KEY,
  temperature: 0,
  maxRetries: 0,
});

export const qwen = new ChatGroq({
  model: "qwen/qwen3.8-27b",
  apiKey: process.env.GROQ_API_KEY,
  temperature: 0,
  maxRetries: 0,
  // Free tier has only 8K tokens/min. "low" keeps reasoning tokens small;
  // "medium" made audit prompts exceed the limit.
  modelKwargs: { reasoning_effort: "low" },
});

// ---------- Cloudflare (Gemma 4) ----------
// Gemma thinks by default, which is slow and costs tokens.
// We turn thinking OFF by editing the request before it is sent.
const CF_URL = `https://api.cloudflare.com/client/v4/accounts/${process.env.CLOUDFLARE_ACCOUNT_ID}/ai/v1`;

export const gemma = new ChatOpenAI({
  model: "@cf/google/gemma-4-26b-a4b-it",
  apiKey: process.env.CLOUDFLARE_API_TOKEN,
  temperature: 0,
  maxTokens: 4096,
  maxRetries: 0,
  configuration: {
    baseURL: CF_URL,
    fetch: (url, init) => {
      if (typeof init?.body === "string") {
        const body = JSON.parse(init.body);
        body.chat_template_kwargs = { enable_thinking: false };
        init = { ...init, body: JSON.stringify(body) };
      }
      return fetch(url, init);
    },
  },
});

// ---------- Which node uses which model ----------
// Each node has a main model and one or more backups (used if the previous one
// fails or gives an unusable answer). Backups are ordered and spread across
// providers, so one rate limit or outage does not stop the pipeline.
//
// Why this split: Groq's free tier is only 10 requests/min and 8K tokens/min
// per model. 12 source-notes calls and a huge audit prompt do not fit there,
// so Gemini handles those (it already did as backup), Groq handles the few
// calls that fit its limit, and Cloudflare Gemma is the fallback everywhere.

export const translatorModel = gemma;
export const translatorBackup = geminiLite;

// Notes: one call per source, so use Gemini main; Gemma + Groq as backups.
export const notesModel = geminiLite;
export const notesBackup = [gemma, gptOss20b];

// Writer: Gemini is reliable for longer report prompts; Groq + Gemma as backups.
// (Groq gpt-oss-120b sometimes returned an empty report for these prompts.)
export const summaryModel = geminiLite;
export const summaryBackup = [gptOss120b, gemma];

export const critiqueModel = geminiLite;
export const critiqueBackup = gemma;

// Audit: Gemini handles the prompt size; Qwen + Gemma as backups.
export const verifierModel = geminiLite;
export const verifierBackup = [qwen, gemma];

// Meaning check uses a different model from the auditor on purpose.
export const judgeModel = gptOss120b;
export const judgeBackup = [gemma, geminiLite];
