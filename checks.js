// Plain-code checks shared by notes.js (pre-filter) and verify.js (audit).

// Make text easy to compare: lowercase, plain quotes and dashes, single spaces.
export function normalize(text) {
  return String(text ?? "")
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/["“”]/g, "")
    .replace(/[‐‑–—]/g, "-")
    .replace(/\s+/g, " ")
    .trim();
}

// Returns "" if the quote is really inside the source text.
// Otherwise returns the reason or the first piece that was NOT found.
export function missingPiece(quote, sourceText) {
  // A question is a title, not evidence.
  if (String(quote ?? "").trim().endsWith("?"))
    return "the quote is a question, not evidence";

  const source = normalize(sourceText);

  // The model sometimes joins passages with "[...]" or "...".
  // Check each piece on its own.
  const pieces = String(quote ?? "")
    .split(/\[\.\.\.\]|\.\.\.|…/)
    .map(normalize)
    .filter((piece) => piece.length > 0);

  if (pieces.length === 0) return "the quote is empty";

  for (const piece of pieces) {
    if (piece.length < 15) return `piece too short: "${piece}"`;
    if (!source.includes(piece))
      return `not found in source: "${piece.slice(0, 70)}"`;
  }

  return "";
}

// "65 percent" and "65 %" both become "65%", so they can be compared.
export function squashNumbers(text) {
  return normalize(text)
    .replace(/\s*percent/g, "%")
    .replace(/\s+%/g, "%");
}

// Every percentage or decimal number in the claim must also appear in the quote.
// Returns "" if all are there, otherwise the reason.
export function numberNotInQuote(claim, quote) {
  const numbers = squashNumbers(claim).match(/\d[\d,]*\.?\d*%|\d+\.\d+/g) || [];
  const quoteText = squashNumbers(quote);

  const missing = numbers.find((n) => !quoteText.includes(n));
  return missing ? `number not in the quote: "${missing}"` : "";
}
