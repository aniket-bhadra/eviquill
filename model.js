import { ChatGoogleGenerativeAI } from "@langchain/google-genai";
import { ChatMistralAI } from "@langchain/mistralai";
import { ChatGroq } from "@langchain/groq";

// Gemini models
export const translatorModel = new ChatGoogleGenerativeAI({
  model: process.env.GEMINI_TRANSLATOR_MODEL || "gemini-3.5-flash-lite",
  apiKey: process.env.GOOGLE_API_KEY,
  temperature: 0,
});

// Mistral models
export const mistral3b = new ChatMistralAI({
  modelName: "ministral-3b-2512",
  apiKey: process.env.MISTRAL_API_KEY,
  temperature: 0,
});

export const mistral8b = new ChatMistralAI({
  modelName: process.env.MISTRAL_CRITIQUE_MODEL || "ministral-8b-2512",
  apiKey: process.env.MISTRAL_API_KEY,
  temperature: 0,
});

export const mistral14b = new ChatMistralAI({
  modelName: process.env.MISTRAL_SUMMARY_MODEL || "ministral-14b-2512",
  apiKey: process.env.MISTRAL_API_KEY,
  temperature: 0,
});

// Groq model
export const verifierModel = new ChatGroq({
  model: process.env.GROQ_VERIFIER_MODEL || "openai/gpt-oss-20b",
  apiKey: process.env.GROQ_API_KEY,
  temperature: 0,
});

// Easy model switching for experimentation
export const summaryModel = mistral14b;
export const critiqueModel = mistral8b;
