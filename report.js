import fs from "fs";
import pc from "picocolors";
import {
  panel,
  panelWidth,
  panelInnerWidth,
  wrapLine,
  answerPanel,
} from "./ui.js";

const LABELS = {
  supported: "SUPPORTED",
  contradicted: "CONTRADICTED",
  unsupported: "UNSUPPORTED",
};

const VERDICT_COLOR = {
  supported: pc.green,
  contradicted: pc.red,
  unsupported: pc.yellow,
};

function countClaims(claims) {
  return {
    total: claims.length,
    supported: claims.filter((c) => c.verdict === "supported").length,
    contradicted: claims.filter((c) => c.verdict === "contradicted").length,
    unsupported: claims.filter((c) => c.verdict === "unsupported").length,
  };
}

export function reportMetrics(results, claims) {
  return { sources: results.length, ...countClaims(claims) };
}

function domainOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url || "source";
  }
}

// Quotes often come back wrapped in their own quotes; avoid showing ""..."".
function displayQuote(quote) {
  const clean = String(quote ?? "").replace(/\s+/g, " ").trim();
  return clean.replace(/^["“](.*)["”]$/s, "$1");
}

function cleanText(text) {
  return String(text ?? "").replace(/\s+/g, " ").trim();
}

function numberedGroups(claims) {
  const numbered = claims.map((c, i) => ({ ...c, n: i + 1 }));
  return {
    contradicted: numbered.filter((c) => c.verdict === "contradicted"),
    unsupported: numbered.filter((c) => c.verdict === "unsupported"),
    supported: numbered.filter((c) => c.verdict === "supported"),
  };
}

// One-line metrics header shown at the top of the answer in the saved report.
export function formatMetricsMarkdown(results, claims) {
  const m = reportMetrics(results, claims);
  return [
    `**Sources found:** ${m.sources}`,
    `**Claims audited:** ${m.total}`,
    `**Verified right:** ${m.supported}/${m.total}`,
    `**Contradicted:** ${m.contradicted}`,
    `**Unsupported:** ${m.unsupported}`,
  ].join(" | ");
}

// Markdown audit used in the saved report and in the finalAnswer string.
export function formatAudit(claims) {
  const counts = countClaims(claims);
  if (counts.total === 0) {
    return "## Claim Audit\n\nNo key claims were found to audit.";
  }

  const groups = numberedGroups(claims);
  const lines = [
    "## Claim Audit",
    "",
    `**CLAIM AUDIT: ${counts.supported}/${counts.total} key claims verified right**`,
    "",
    `Supported: ${counts.supported} | Contradicted: ${counts.contradicted} | Unsupported: ${counts.unsupported}`,
  ];

  const addGroup = (title, list) => {
    if (list.length === 0) return;
    lines.push("", `### ${title} (${list.length})`, "");
    list.forEach((c, index) => {
      lines.push(
        `**${c.n}. [${LABELS[c.verdict]}]** - ${cleanText(c.claim)}`,
        "",
      );
      if (c.note) {
        const label = c.verdict === "supported" ? "Note" : "Why";
        lines.push(`- **${label}:** ${cleanText(c.note)}`);
      }
      if (c.quote) {
        lines.push(`- **Quote:** "${displayQuote(c.quote)}"`);
      }
      if (c.source_url) {
        lines.push(
          `- **Source:** [${domainOf(c.source_url)}](${c.source_url})`,
        );
      }
      if (index < list.length - 1) lines.push("");
    });
  };

  addGroup("Contradicted", groups.contradicted);
  addGroup("Unsupported", groups.unsupported);
  addGroup("Supported Claims", groups.supported);

  return lines.join("\n").trimEnd();
}

// Turn report Markdown into clean terminal text (no raw [text](url) syntax).
// When width is given, lines are wrapped before colors are added.
export function formatSummaryForTerminal(summary, width = 0) {
  const out = [];
  const limit = width > 0 ? Math.max(16, width) : 0;
  const lines = String(summary ?? "")
    .replace(/\r\n/g, "\n")
    .split("\n");

  const wrap = (text, firstIndent = "", nextIndent = firstIndent) =>
    limit > 0
      ? wrapLine(text, limit, firstIndent, nextIndent)
      : [`${firstIndent}${text}`.trimEnd()];

  const style = (text) =>
    text.replace(/\*\*([^*]+)\*\*/g, (_, inner) => pc.bold(inner));

  for (const raw of lines) {
    let text = raw.trim();
    if (!text) {
      if (out.length > 0 && out[out.length - 1] !== "") out.push("");
      continue;
    }

    text = text.replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, "$1");

    if (/^#{1,6}\s+/.test(text)) {
      if (out.length > 0 && out[out.length - 1] !== "") out.push("");
      const heading = text.replace(/^#{1,6}\s+/, "");
      const headingLines = limit > 0 ? wrapLine(heading, limit) : [heading];
      headingLines.forEach((line) => {
        out.push(pc.bold(pc.cyan(style(line))));
      });
      out.push("");
    } else if (/^[-*•]\s+/.test(text)) {
      const item = text.replace(/^[-*•]\s+/, "");
      const bulletLines = wrap(item, "  - ", "    ");
      bulletLines.forEach((lineText, i) => {
        if (i === 0) {
          out.push(`  ${pc.dim("-")} ${style(lineText.replace(/^  - /, ""))}`);
        } else {
          out.push(`    ${style(lineText.replace(/^    /, ""))}`);
        }
      });
    } else {
      const paraLines = wrap(text, "", "");
      paraLines.forEach((lineText) => out.push(style(lineText)));
    }
  }

  return out.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

// Full terminal output: metrics header + answer first, then claim audit, then save path.
export function formatTerminalReport({
  question,
  summary,
  claims,
  results,
  file,
}) {
  const m = reportMetrics(results, claims);
  const groups = numberedGroups(claims);
  const width = panelWidth();
  const inner = panelInnerWidth();

  const questionLines = wrapLine(
    `Question: ${cleanText(question)}`,
    inner,
    "",
    "          ",
  );
  questionLines[0] = questionLines[0].replace(
    /^Question:/,
    pc.dim("Question:"),
  );

  const header = [
    pc.bold(pc.cyan("RESEARCH REPORT")),
    ...questionLines,
    "",
    `${pc.dim("Sources found:")} ${pc.bold(m.sources)} ${pc.dim("|")} ${pc.dim("Claims audited:")} ${pc.bold(m.total)}`,
    `${pc.green(pc.bold(`Verified right: ${m.supported}/${m.total}`))} ${pc.dim("|")} ${pc.dim("Contradicted:")} ${pc.bold(m.contradicted)} ${pc.dim("|")} ${pc.dim("Unsupported:")} ${pc.bold(m.unsupported)}`,
  ];

  const out = [
    "",
    panel(header.join("\n"), { width }),
    "",
    answerPanel(formatSummaryForTerminal(summary, inner), { width }),
    "",
    pc.bold(
      pc.cyan(
        `CLAIM AUDIT: ${m.supported}/${m.total} key claims verified right`,
      ),
    ),
    "=".repeat(width),
    "",
    `   ${pc.green("[ok]")} Supported: ${pc.bold(m.supported)}   ${pc.red("[x]")} Contradicted: ${pc.bold(m.contradicted)}   ${pc.yellow("[!]")} Unsupported: ${pc.bold(m.unsupported)}`,
  ];

  const attention = claims
    .map((c, i) => ({ ...c, n: i + 1 }))
    .filter((c) => c.verdict !== "supported");

  if (attention.length > 0) {
    out.push(
      "",
      `   ${pc.bold(pc.yellow(`NEEDS ATTENTION (${attention.length})`))}`,
      `   ${"-".repeat(width)}`,
    );
    attention.forEach((c) => {
      const tag = VERDICT_COLOR[c.verdict](`[${LABELS[c.verdict]}]`);
      out.push("", `   ${c.n}. ${tag} ${cleanText(c.claim)}`);
      if (c.quote) {
        out.push(`      ${pc.dim("Quote:")} "${displayQuote(c.quote)}"`);
      }
      if (c.note) out.push(`      ${pc.dim("Why:")}   ${cleanText(c.note)}`);
      if (c.source_url) {
        out.push(`      ${pc.dim("Source:")} ${c.source_url}`);
      }
    });
  }

  if (groups.supported.length > 0) {
    out.push(
      "",
      `   ${pc.bold(pc.green(`SUPPORTED CLAIMS (${groups.supported.length})`))}`,
      `   ${"-".repeat(width)}`,
    );
    groups.supported.forEach((c) => {
      out.push("", `   ${c.n}. ${cleanText(c.claim)}`);
      if (c.quote) {
        out.push(`      ${pc.dim("Quote:")} "${displayQuote(c.quote)}"`);
      }
      if (c.source_url) {
        out.push(`      ${pc.dim("Source:")} ${c.source_url}`);
      }
      if (c.note) out.push(`      ${pc.dim("Note:")} ${cleanText(c.note)}`);
    });
  }

  if (file) {
    const fileLines = wrapLine(`Saved to: ${file}`, inner, "", "          ");
    fileLines[0] = fileLines[0].replace(/^Saved to:/, pc.dim("Saved to:"));
    out.push(
      "",
      panel(fileLines.join("\n"), {
        borderColor: "green",
        width,
      }),
      "",
    );
  }

  return out.join("\n");
}

// Full Markdown file: metrics + answer first, then claims/quotes, then sources.
export function buildMarkdownReport(question, summary, claims, results) {
  const sourcesText = results.length
    ? results
        .map((r, i) => {
          const title = r.title || r.url;
          const perspective = r.perspective ? ` - *${r.perspective}*` : "";
          return `${i + 1}. [${title}](${r.url})${perspective}`;
        })
        .join("\n")
    : "_No sources._";

  return `# ${question}

${formatMetricsMarkdown(results, claims)}

## Answer

${String(summary ?? "").trim()}

${formatAudit(claims)}

---

## Sources (${results.length})

${sourcesText}
`;
}

// Save the full report, every claim with its quote, and all sources to a .md file.
export function saveReport(question, summary, claims, results) {
  fs.mkdirSync("reports", { recursive: true });
  const file = `reports/report-${Date.now()}.md`;
  fs.writeFileSync(file, buildMarkdownReport(question, summary, claims, results));
  return file;
}
