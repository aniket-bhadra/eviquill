// One shared Gemini model, used by both the summarize and critique nodes.
// (Putting it here means we only create one model object, not two.)
import { ChatGoogleGenerativeAI } from "@langchain/google-genai";

export const model = new ChatGoogleGenerativeAI({
  model: "gemini-3.6-flash",
  apiKey: process.env.GOOGLE_API_KEY,
});
