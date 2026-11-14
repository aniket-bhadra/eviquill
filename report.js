import fs from "fs";

const ICONS = { supported: "✅", contradicted: "❌", unsupported: "⚠️" };

// Short audit text shown in the CLI under the report.
export function formatAudit(claims) {
  if (claims.length === 0) return "";

  const good = claims.filter((c) => c.verdict === "supported").length;
  const lines = claims.map((c) => {
    const proof = c.quote
      ? `\n     "${c.quote}"\n     ${c.source_url}`
      : c.note
        ? `\n     (${c.note})`
        : "";
    return `${ICONS[c.verdict]} ${c.claim}${proof}`;
  });

  return `CLAIM AUDIT: ${good}/${claims.length} claims supported\n${"-".repeat(40)}\n${lines.join("\n\n")}`;
}

// Save the full report, every claim with its quote, and all sources to a .md file.
export function saveReport(question, finalAnswer, claims, results) {
  fs.mkdirSync("reports", { recursive: true });
  const file = `reports/report-${Date.now()}.md`;

  const claimsText = claims
    .map(
      (c, i) =>
        `${i + 1}. ${ICONS[c.verdict]} **${c.verdict}**: ${c.claim}\n   - Source: ${c.source_url || "none"}\n   - Quote: "${c.quote}"`,
    )
    .join("\n");

  const sourcesText = results
    .map((r) => `- [${r.title}](${r.url}) (${r.perspective})`)
    .join("\n");

  const content = `# ${question}\n\n${finalAnswer}\n\n---\n\n## Claims and quotes\n\n${claimsText}\n\n## All sources\n\n${sourcesText}\n`;

  fs.writeFileSync(file, content);
  return file;
}
