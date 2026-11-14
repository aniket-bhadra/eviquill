import fs from "fs";

const ICONS = { supported: "✅", contradicted: "❌", unsupported: "⚠️" };

// Short audit text shown in the CLI under the report.
export function formatAudit(claims) {
  if (claims.length === 0) return "";

  const good = claims.filter((c) => c.verdict === "supported").length;

  const lines = claims.map((c) => {
    let text = `${ICONS[c.verdict]} ${c.claim}`;
    if (c.quote) text += `\n     "${c.quote}"\n     ${c.source_url}`;
    if (c.note) text += `\n     (${c.note})`;
    return text;
  });

  return `CLAIM AUDIT: ${good}/${claims.length} key claims supported\n${"-".repeat(40)}\n${lines.join("\n\n")}`;
}

// Save the full report, every claim with its quote, and all sources to a .md file.
export function saveReport(question, finalAnswer, claims, results) {
  fs.mkdirSync("reports", { recursive: true });
  const file = `reports/report-${Date.now()}.md`;

  const claimsText = claims
    .map((c, i) => {
      let text = `${i + 1}. ${ICONS[c.verdict]} **${c.verdict}**: ${c.claim}\n   - Source: ${c.source_url || "none"}\n   - Quote: "${c.quote}"`;
      if (c.note) text += `\n   - Note: ${c.note}`;
      return text;
    })
    .join("\n");

  const sourcesText = results
    .map((r, i) => `${i + 1}. [${r.title}](${r.url}) (${r.perspective})`)
    .join("\n");

  const content = `# ${question}\n\n${finalAnswer}\n\n---\n\n## Claims and quotes\n\n${claimsText}\n\n## All sources\n\n${sourcesText}\n`;

  fs.writeFileSync(file, content);
  return file;
}
