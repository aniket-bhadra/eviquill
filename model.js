// All models live here. Every node picks a model from this file.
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
  // Qwen thinks A LOT on max effort. "medium" keeps it fast.
  // If Groq rejects this line, delete it.
  modelKwargs: { reasoning_effort: "medium" },
});

// ---------- Cloudflare (Gemma 4) ----------
// Gemma thinks by default, which is slow and costs tokens.
// We turn thinking OFF by editing the request before it is sent.
const CF_URL = `https://api.cloudflare.com/client/v4/accounts/${process.env.CLOUDFLARE_ACCOUNT_ID}/ai/v1`;

export const gemma = new ChatOpenAI({
  model: "@cf/google/gemma-4-26b-a4b-it",
  apiKey: process.env.CLOUDFLARE_API_TOKEN,
  temperature: 0,
  maxTokens: 600,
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
// Each node has a main model and a backup (used if the main one fails).
export const translatorModel = gemma;
export const translatorBackup = geminiLite;

export const summaryModel = gptOss120b;
export const summaryBackup = gptOss20b;

export const critiqueModel = geminiLite;
export const critiqueBackup = gemma;

// Qwen first. Gemini is the backup because Groq's size limits are small.
export const verifierModel = qwen;
export const verifierBackup = geminiLite;
