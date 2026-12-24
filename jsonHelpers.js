// Helpers for reading JSON answers from models (used by notes.js and verify.js).

// Some models return the answer as a list of parts instead of one string.
export function textOf(content) {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => (typeof part === "string" ? part : (part.text ?? "")))
      .join("");
  }
  return String(content);
}

// Models sometimes add thinking text or ```json around the answer.
// Cut out just the { ... } part, then check it with zod.
export function parseJson(text, schema) {
  const clean = String(text).replace(/<think>[\s\S]*?<\/think>/g, "");
  const start = clean.indexOf("{");
  const end = clean.lastIndexOf("}");
  if (start === -1 || end === -1)
    throw new Error("no JSON found in the answer");

  // A stray line break inside a quote breaks JSON, so turn control characters into spaces.
  const json = clean.slice(start, end + 1).replace(/[\u0000-\u001F]+/g, " ");
  return schema.parse(JSON.parse(json));
}
